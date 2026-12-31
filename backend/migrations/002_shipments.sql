BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.schema_migrations
        WHERE version = 1 AND name = '001_accounts'
    ) THEN
        RAISE EXCEPTION 'Migration 001 is required';
    END IF;
END;
$$;

CREATE TABLE public.shipments (

    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    order_number bigint
        GENERATED ALWAYS AS IDENTITY (START WITH 10001)
        UNIQUE,

    logistician_id uuid NOT NULL
        REFERENCES public.logistician_profiles(user_id)
        ON DELETE RESTRICT,

    status varchar(20) NOT NULL DEFAULT 'new'
        CHECK (status IN (
            'new',
            'accepted',
            'in_transit',
            'completed',
            'dispute',
            'cancelled'
        )),

    from_city text NOT NULL
        CHECK (length(trim(from_city)) > 0),

    from_area text,
    loading_address text,

    from_latitude numeric(9,6)
        CHECK (from_latitude BETWEEN -90 AND 90),

    from_longitude numeric(9,6)
        CHECK (from_longitude BETWEEN -180 AND 180),

    to_city text NOT NULL
        CHECK (length(trim(to_city)) > 0),

    to_area text,
    unloading_address text,

    to_latitude numeric(9,6)
        CHECK (to_latitude BETWEEN -90 AND 90),

    to_longitude numeric(9,6)
        CHECK (to_longitude BETWEEN -180 AND 180),

    distance_km numeric(12,3)
        CHECK (distance_km > 0),

    cargo text NOT NULL
        CHECK (length(trim(cargo)) > 0),

    weight_tons numeric(14,2) NOT NULL
        CHECK (weight_tons > 0),

    volume_text text,

    volume_m3 numeric(14,2)
        CHECK (volume_m3 > 0),

    loading_method text,

    scale_length_m numeric(12,2)
        CHECK (scale_length_m > 0),

    scale_capacity_tons numeric(12,2)
        CHECK (scale_capacity_tons > 0),

    height_limit_m numeric(12,2)
        CHECK (height_limit_m > 0),

    weight_limit_tons numeric(12,2)
        CHECK (weight_limit_tons > 0),

    documents text,

    pickup_date date NOT NULL,

    price_rub numeric(18,2) NOT NULL
        CHECK (price_rub > 0),

    payment_method text,

    contact_phone text,
    phone_consent_at timestamptz,

    notes text NOT NULL DEFAULT '',

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    archived_at timestamptz,
    cancelled_at timestamptz,
    cancellation_reason text,

    CHECK (
        (from_latitude IS NULL) =
        (from_longitude IS NULL)
    ),

    CHECK (
        (to_latitude IS NULL) =
        (to_longitude IS NULL)
    ),

    CHECK (
        volume_text IS NULL OR volume_m3 IS NULL
    ),

    CHECK (
        contact_phone IS NULL OR (
            length(trim(contact_phone)) > 0
            AND phone_consent_at IS NOT NULL
        )
    ),

    CHECK (
        (status = 'cancelled') =
        (cancelled_at IS NOT NULL)
    )
);

CREATE INDEX shipments_logistician_idx
    ON public.shipments(logistician_id, created_at DESC);

CREATE INDEX shipments_status_idx
    ON public.shipments(status, created_at DESC);

CREATE INDEX shipments_available_idx
    ON public.shipments(pickup_date, created_at DESC)
    WHERE status = 'new' AND archived_at IS NULL;

CREATE INDEX shipments_route_idx
    ON public.shipments(
        lower(from_city),
        lower(to_city)
    );

CREATE INDEX shipments_cargo_idx
    ON public.shipments(cargo);

CREATE TRIGGER shipments_updated_at
BEFORE UPDATE ON public.shipments
FOR EACH ROW
EXECUTE FUNCTION public.gp_updated_at();

CREATE TABLE public.shipment_points (

    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shipment_id uuid NOT NULL
        REFERENCES public.shipments(id)
        ON DELETE CASCADE,

    position integer NOT NULL
        CHECK (position >= 1),

    city text NOT NULL
        CHECK (length(trim(city)) > 0),

    area text,
    address text,

    latitude numeric(9,6)
        CHECK (latitude BETWEEN -90 AND 90),

    longitude numeric(9,6)
        CHECK (longitude BETWEEN -180 AND 180),

    created_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (shipment_id, position),

    CHECK (
        (latitude IS NULL) =
        (longitude IS NULL)
    )
);

CREATE INDEX shipment_points_city_idx
    ON public.shipment_points(lower(city));

CREATE TABLE public.shipment_vehicle_types (

    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    shipment_id uuid NOT NULL
        REFERENCES public.shipments(id)
        ON DELETE CASCADE,

    vehicle_type text NOT NULL
        CHECK (length(trim(vehicle_type)) > 0),

    is_custom boolean NOT NULL DEFAULT false,

    position integer NOT NULL DEFAULT 1
        CHECK (position >= 1),

    created_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (shipment_id, vehicle_type),
    UNIQUE (shipment_id, position)
);

CREATE INDEX shipment_vehicle_type_idx
    ON public.shipment_vehicle_types(vehicle_type);

CREATE TABLE public.route_subscriptions (

    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    driver_id uuid NOT NULL
        REFERENCES public.driver_profiles(user_id)
        ON DELETE CASCADE,

    from_city text NOT NULL
        CHECK (length(trim(from_city)) > 0),

    from_area text,

    to_city text NOT NULL
        CHECK (length(trim(to_city)) > 0),

    to_area text,

    is_active boolean NOT NULL DEFAULT true,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX subscriptions_driver_idx
    ON public.route_subscriptions(driver_id, is_active);

CREATE INDEX subscriptions_route_idx
    ON public.route_subscriptions(
        lower(from_city),
        lower(to_city)
    )
    WHERE is_active;

CREATE UNIQUE INDEX subscriptions_unique_idx
    ON public.route_subscriptions(
        driver_id,
        lower(trim(from_city)),
        lower(trim(coalesce(from_area, ''))),
        lower(trim(to_city)),
        lower(trim(coalesce(to_area, '')))
    );

CREATE TRIGGER subscriptions_updated_at
BEFORE UPDATE ON public.route_subscriptions
FOR EACH ROW
EXECUTE FUNCTION public.gp_updated_at();

GRANT SELECT ON public.shipments TO gp_app;

GRANT INSERT (
    logistician_id,
    from_city, from_area, loading_address,
    from_latitude, from_longitude,
    to_city, to_area, unloading_address,
    to_latitude, to_longitude,
    distance_km, cargo, weight_tons,
    volume_text, volume_m3, loading_method,
    scale_length_m, scale_capacity_tons,
    height_limit_m, weight_limit_tons,
    documents, pickup_date, price_rub,
    payment_method, contact_phone,
    phone_consent_at, notes
) ON public.shipments TO gp_app;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.shipment_points,
   public.shipment_vehicle_types,
   public.route_subscriptions
TO gp_app;

INSERT INTO public.schema_migrations(version, name)
VALUES (2, '002_shipments');

COMMIT;
