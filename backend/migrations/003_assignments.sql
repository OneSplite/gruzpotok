BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.schema_migrations
        WHERE version = 2
        AND name = '002_shipments'
    ) THEN
        RAISE EXCEPTION 'Migration 002 required';
    END IF;
END;
$$;

ALTER TABLE public.vehicles
ADD CONSTRAINT vehicles_id_driver_unique
UNIQUE (id, driver_id);

CREATE TABLE public.shipment_assignments (

    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shipment_id uuid NOT NULL
        REFERENCES public.shipments(id)
        ON DELETE RESTRICT,

    driver_id uuid NOT NULL
        REFERENCES public.driver_profiles(user_id)
        ON DELETE RESTRICT,

    vehicle_id uuid NOT NULL,

    accepted_at timestamptz NOT NULL DEFAULT now(),

    started_at timestamptz,

    completed_at timestamptz,

    released_at timestamptz,

    release_reason text,

    created_at timestamptz NOT NULL DEFAULT now(),

    updated_at timestamptz NOT NULL DEFAULT now(),

    FOREIGN KEY (vehicle_id, driver_id)
        REFERENCES public.vehicles(id, driver_id)
        ON DELETE RESTRICT,

    UNIQUE (id, shipment_id),

    CHECK (
        started_at IS NULL
        OR started_at >= accepted_at
    ),

    CHECK (
        completed_at IS NULL
        OR (
            started_at IS NOT NULL
            AND completed_at >= started_at
        )
    ),

    CHECK (
        released_at IS NULL
        OR released_at >= accepted_at
    ),

    CHECK (
        completed_at IS NULL
        OR released_at IS NULL
    ),

    CHECK (
        released_at IS NULL
        OR (
            release_reason IS NOT NULL
            AND length(trim(release_reason)) > 0
        )
    )
);

CREATE UNIQUE INDEX assignments_one_current
ON public.shipment_assignments(shipment_id)
WHERE released_at IS NULL;

CREATE INDEX assignments_driver_idx
ON public.shipment_assignments(
    driver_id,
    accepted_at DESC
);

CREATE INDEX assignments_vehicle_idx
ON public.shipment_assignments(vehicle_id);

CREATE INDEX assignments_active_driver_idx
ON public.shipment_assignments(driver_id)
WHERE released_at IS NULL
AND completed_at IS NULL;

CREATE TRIGGER assignments_updated_at
BEFORE UPDATE ON public.shipment_assignments
FOR EACH ROW
EXECUTE FUNCTION public.gp_updated_at();

CREATE TABLE public.shipment_events (

    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shipment_id uuid NOT NULL
        REFERENCES public.shipments(id)
        ON DELETE RESTRICT,

    assignment_id uuid,

    actor_user_id uuid
        REFERENCES public.users(id)
        ON DELETE RESTRICT,

    event_type varchar(50) NOT NULL,

    previous_status varchar(20),

    new_status varchar(20),

    details jsonb NOT NULL DEFAULT '{}'::jsonb,

    created_at timestamptz NOT NULL DEFAULT now(),

    FOREIGN KEY (assignment_id, shipment_id)
        REFERENCES public.shipment_assignments(
            id, shipment_id
        )
        ON DELETE RESTRICT,

    CHECK (length(trim(event_type)) > 0),

    CHECK (jsonb_typeof(details) = 'object'),

    CHECK (
        previous_status IS NULL
        OR previous_status IN (
            'new',
            'accepted',
            'in_transit',
            'completed',
            'dispute',
            'cancelled'
        )
    ),

    CHECK (
        new_status IS NULL
        OR new_status IN (
            'new',
            'accepted',
            'in_transit',
            'completed',
            'dispute',
            'cancelled'
        )
    )
);

CREATE INDEX shipment_events_history_idx
ON public.shipment_events(
    shipment_id,
    created_at DESC
);

CREATE INDEX shipment_events_actor_idx
ON public.shipment_events(
    actor_user_id,
    created_at DESC
);

CREATE INDEX shipment_events_assignment_idx
ON public.shipment_events(assignment_id);

CREATE FUNCTION public.gp_shipment_created_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    INSERT INTO public.shipment_events(
        shipment_id,
        actor_user_id,
        event_type,
        previous_status,
        new_status
    )
    VALUES (
        NEW.id,
        NEW.logistician_id,
        'shipment_created',
        NULL,
        NEW.status
    );

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION
public.gp_shipment_created_event()
FROM PUBLIC;

CREATE TRIGGER shipment_created_history
AFTER INSERT ON public.shipments
FOR EACH ROW
EXECUTE FUNCTION public.gp_shipment_created_event();

CREATE FUNCTION public.gp_accept_shipment(
    p_shipment_id uuid,
    p_driver_id uuid,
    p_vehicle_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_shipment public.shipments%ROWTYPE;
    v_assignment_id uuid;
BEGIN

    IF p_shipment_id IS NULL
       OR p_driver_id IS NULL
       OR p_vehicle_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_ARGUMENTS';
    END IF;

    SELECT *
    INTO v_shipment
    FROM public.shipments
    WHERE id = p_shipment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'SHIPMENT_NOT_FOUND';
    END IF;

    IF v_shipment.status <> 'new'
       OR v_shipment.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'SHIPMENT_NOT_AVAILABLE';
    END IF;

    IF v_shipment.logistician_id = p_driver_id THEN
        RAISE EXCEPTION 'OWN_SHIPMENT_FORBIDDEN';
    END IF;

    PERFORM 1
    FROM public.users u
    JOIN public.driver_profiles d
        ON d.user_id = u.id
    WHERE u.id = p_driver_id
      AND u.status = 'active'
    FOR SHARE OF u, d;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'DRIVER_NOT_ACTIVE';
    END IF;

    PERFORM 1
    FROM public.users u
    WHERE u.id = v_shipment.logistician_id
      AND u.status = 'active'
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'LOGISTICIAN_NOT_ACTIVE';
    END IF;

    PERFORM 1
    FROM public.vehicles
    WHERE id = p_vehicle_id
      AND driver_id = p_driver_id
      AND is_active = true
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'VEHICLE_NOT_AVAILABLE';
    END IF;

    INSERT INTO public.shipment_assignments(
        shipment_id,
        driver_id,
        vehicle_id
    )
    VALUES (
        p_shipment_id,
        p_driver_id,
        p_vehicle_id
    )
    RETURNING id INTO v_assignment_id;

    UPDATE public.shipments
    SET status = 'accepted'
    WHERE id = p_shipment_id;

    INSERT INTO public.shipment_events(
        shipment_id,
        assignment_id,
        actor_user_id,
        event_type,
        previous_status,
        new_status,
        details
    )
    VALUES (
        p_shipment_id,
        v_assignment_id,
        p_driver_id,
        'shipment_accepted',
        'new',
        'accepted',
        jsonb_build_object(
            'vehicle_id', p_vehicle_id
        )
    );

    RETURN v_assignment_id;

END;
$$;

REVOKE ALL ON FUNCTION
public.gp_accept_shipment(uuid, uuid, uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
public.gp_accept_shipment(uuid, uuid, uuid)
TO gp_app;

REVOKE ALL ON
public.shipment_assignments,
public.shipment_events
FROM gp_app;

GRANT SELECT ON
public.shipment_assignments,
public.shipment_events
TO gp_app;

INSERT INTO public.schema_migrations(
    version,
    name
)
VALUES (
    3,
    '003_assignments'
);

COMMIT;
