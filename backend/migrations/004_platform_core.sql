BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(12003004);
DO $$
BEGIN
  IF (SELECT max(version) FROM public.schema_migrations)
     IS DISTINCT FROM 3 THEN
    RAISE EXCEPTION 'EXPECTED_MIGRATION_003';
  END IF;
END;
$$;
-- ======================================
-- CHAT
-- ======================================
CREATE TABLE public.conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shipment_id uuid NOT NULL
        REFERENCES public.shipments(id)
        ON DELETE RESTRICT,
    assignment_id uuid NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz,
    FOREIGN KEY (assignment_id, shipment_id)
        REFERENCES public.shipment_assignments(
            id, shipment_id
        ) ON DELETE RESTRICT
);
CREATE INDEX conversations_shipment_idx
ON public.conversations(shipment_id);
CREATE TABLE public.messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL
        REFERENCES public.conversations(id)
        ON DELETE RESTRICT,
    sender_id uuid NOT NULL
        REFERENCES public.users(id)
        ON DELETE RESTRICT,
    body text NOT NULL,
    client_message_id uuid NOT NULL,
    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),
    CHECK (
        length(trim(body)) BETWEEN 1 AND 4000
    ),
    UNIQUE (
        conversation_id,
        sender_id,
        client_message_id
    )
);
CREATE INDEX messages_history_idx
ON public.messages(
    conversation_id,
    created_at DESC,
    id DESC
);
CREATE TABLE public.message_reads (
    message_id uuid NOT NULL
        REFERENCES public.messages(id)
        ON DELETE CASCADE,
    user_id uuid NOT NULL
        REFERENCES public.users(id)
        ON DELETE CASCADE,
    read_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(message_id,user_id)
);
-- ======================================
-- TRACKING
-- ======================================
CREATE TABLE public.tracking_consents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    assignment_id uuid NOT NULL
        REFERENCES public.shipment_assignments(id)
        ON DELETE RESTRICT,
    granted_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    consent_version text NOT NULL,
    CHECK (
        revoked_at IS NULL
        OR revoked_at >= granted_at
    )
);
CREATE UNIQUE INDEX tracking_one_consent
ON public.tracking_consents(assignment_id)
WHERE revoked_at IS NULL;
CREATE TABLE public.driver_locations (
    assignment_id uuid PRIMARY KEY
        REFERENCES public.shipment_assignments(id)
        ON DELETE CASCADE,
    latitude_cell smallint NOT NULL
        CHECK (latitude_cell BETWEEN -900 AND 900),
    longitude_cell smallint NOT NULL
        CHECK (longitude_cell BETWEEN -1800 AND 1800),
    updated_at timestamptz NOT NULL
        DEFAULT clock_timestamp()
);
CREATE INDEX driver_locations_time_idx
ON public.driver_locations(updated_at);
-- ======================================
-- DISPUTES
-- ======================================
CREATE TABLE public.disputes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shipment_id uuid NOT NULL
        REFERENCES public.shipments(id),
    assignment_id uuid NOT NULL,
    opened_by uuid NOT NULL
        REFERENCES public.users(id),
    previous_status varchar(20) NOT NULL
        CHECK (
            previous_status IN (
                'accepted','in_transit'
            )
        ),
    reason text NOT NULL
        CHECK (
            length(trim(reason)) BETWEEN 1 AND 3000
        ),
    status varchar(20) NOT NULL DEFAULT 'open'
        CHECK (
            status IN ('open','resolved','closed')
        ),
    created_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz,
    resolution text,
    FOREIGN KEY (assignment_id, shipment_id)
        REFERENCES public.shipment_assignments(
            id, shipment_id
        )
);
CREATE UNIQUE INDEX one_open_dispute
ON public.disputes(shipment_id)
WHERE status = 'open';
CREATE TABLE public.dispute_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id uuid NOT NULL
        REFERENCES public.disputes(id),
    actor_user_id uuid
        REFERENCES public.users(id),
    event_type text NOT NULL,
    description text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dispute_events_history_idx
ON public.dispute_events(dispute_id,created_at);
-- ======================================
-- NOTIFICATIONS
-- ======================================
CREATE TABLE public.notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL
        REFERENCES public.users(id),
    shipment_id uuid
        REFERENCES public.shipments(id),
    event_type text NOT NULL,
    title text NOT NULL,
    body text,
    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),
    read_at timestamptz
);
CREATE INDEX notifications_user_idx
ON public.notifications(
    user_id,created_at DESC
);
CREATE INDEX notifications_unread_idx
ON public.notifications(user_id)
WHERE read_at IS NULL;
CREATE TABLE public.messenger_accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL
        REFERENCES public.users(id),
    provider varchar(20) NOT NULL
        CHECK (
            provider IN (
                'telegram','whatsapp','max'
            )
        ),
    external_user_id text NOT NULL,
    verified_at timestamptz,
    enabled boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(provider,external_user_id),
    UNIQUE(user_id,provider),
    CHECK (
        NOT enabled OR verified_at IS NOT NULL
    )
);
CREATE TABLE public.notification_outbox (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    notification_id uuid NOT NULL
        REFERENCES public.notifications(id),
    messenger_account_id uuid NOT NULL
        REFERENCES public.messenger_accounts(id),
    status varchar(20) NOT NULL DEFAULT 'pending'
        CHECK (
            status IN (
                'pending','processing','sent','failed'
            )
        ),
    attempts integer NOT NULL DEFAULT 0
        CHECK (attempts >= 0),
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    sent_at timestamptz,
    UNIQUE(
        notification_id,
        messenger_account_id
    )
);
CREATE INDEX notification_outbox_pending_idx
ON public.notification_outbox(next_attempt_at)
WHERE status = 'pending';
-- ======================================
-- AUDIT
-- ======================================
CREATE TABLE public.audit_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid
        REFERENCES public.users(id),
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),
    CHECK (jsonb_typeof(details) = 'object')
);
CREATE INDEX audit_user_idx
ON public.audit_log(user_id,created_at DESC);
CREATE INDEX audit_entity_idx
ON public.audit_log(entity_type,entity_id);
-- ======================================
-- AUTOMATIC CHAT AFTER ACCEPTANCE
-- ======================================
CREATE FUNCTION public.gp_assignment_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_owner uuid;
BEGIN
    SELECT logistician_id
    INTO v_owner
    FROM public.shipments
    WHERE id = NEW.shipment_id;
    INSERT INTO public.conversations(
        shipment_id,
        assignment_id
    )
    VALUES (
        NEW.shipment_id,
        NEW.id
    );
    INSERT INTO public.notifications(
        user_id,
        shipment_id,
        event_type,
        title
    )
    VALUES (
        v_owner,
        NEW.shipment_id,
        'shipment_accepted',
        'Водитель принял груз'
    );
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION
public.gp_assignment_created()
FROM PUBLIC;
CREATE TRIGGER assignment_create_chat
AFTER INSERT ON public.shipment_assignments
FOR EACH ROW
EXECUTE FUNCTION public.gp_assignment_created();
-- ======================================
-- AUTOMATIC AUDIT
-- ======================================
CREATE FUNCTION public.gp_event_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    INSERT INTO public.audit_log(
        user_id,
        action,
        entity_type,
        entity_id,
        details
    )
    VALUES (
        NEW.actor_user_id,
        NEW.event_type,
        'shipment',
        NEW.shipment_id,
        jsonb_build_object(
            'from',NEW.previous_status,
            'to',NEW.new_status
        )
    );
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION
public.gp_event_audit()
FROM PUBLIC;
CREATE TRIGGER shipment_event_audit
AFTER INSERT ON public.shipment_events
FOR EACH ROW
EXECUTE FUNCTION public.gp_event_audit();
-- ======================================
-- TRIP LIFECYCLE
-- ======================================
CREATE FUNCTION public.gp_trip_action(
    p_shipment uuid,
    p_actor uuid,
    p_action text,
    p_reason text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    s public.shipments%ROWTYPE;
    a public.shipment_assignments%ROWTYPE;
    v_status text;
    v_event text;
    v_title text;
    v_recipient uuid;
    v_dispute uuid;
    v_now timestamptz;
BEGIN
    IF p_actor IS NULL OR p_action IS NULL THEN
        RAISE EXCEPTION 'INVALID_ARGUMENTS';
    END IF;
    SELECT * INTO s
    FROM public.shipments
    WHERE id = p_shipment
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SHIPMENT_NOT_FOUND';
    END IF;
    IF s.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'SHIPMENT_ARCHIVED';
    END IF;
    PERFORM 1
    FROM public.users
    WHERE id = p_actor
      AND status = 'active'
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'USER_NOT_ACTIVE';
    END IF;
    SELECT * INTO a
    FROM public.shipment_assignments
    WHERE shipment_id = p_shipment
      AND released_at IS NULL
    FOR UPDATE;
    v_now := clock_timestamp();
    IF p_action = 'cancel' THEN
        IF p_actor <> s.logistician_id
           OR s.status <> 'new' THEN
            RAISE EXCEPTION 'CANCEL_FORBIDDEN';
        END IF;
        UPDATE public.shipments
        SET status = 'cancelled',
            cancelled_at = v_now,
            cancellation_reason = left(p_reason,1000)
        WHERE id = p_shipment;
        v_status := 'cancelled';
        v_event := 'shipment_cancelled';
    ELSIF p_action = 'start' THEN
        IF s.status <> 'accepted'
           OR a.id IS NULL
           OR p_actor <> a.driver_id THEN
            RAISE EXCEPTION 'START_FORBIDDEN';
        END IF;
        UPDATE public.shipment_assignments
        SET started_at = v_now
        WHERE id = a.id;
        v_status := 'in_transit';
        v_event := 'trip_started';
        v_title := 'Водитель начал рейс';
        v_recipient := s.logistician_id;
    ELSIF p_action = 'finish' THEN
        IF s.status <> 'in_transit'
           OR a.id IS NULL
           OR p_actor <> a.driver_id THEN
            RAISE EXCEPTION 'FINISH_FORBIDDEN';
        END IF;
        UPDATE public.shipment_assignments
        SET completed_at = v_now
        WHERE id = a.id;
        v_status := 'completed';
        v_event := 'trip_completed';
        v_title := 'Водитель завершил рейс';
        v_recipient := s.logistician_id;
    ELSIF p_action = 'release' THEN
        IF s.status <> 'accepted'
           OR a.id IS NULL
           OR p_actor <> a.driver_id THEN
            RAISE EXCEPTION 'RELEASE_FORBIDDEN';
        END IF;
        IF coalesce(length(trim(p_reason)),0)
           NOT BETWEEN 1 AND 1000 THEN
            RAISE EXCEPTION 'REASON_REQUIRED';
        END IF;
        UPDATE public.shipment_assignments
        SET released_at = v_now,
            release_reason = p_reason
        WHERE id = a.id;
        v_status := 'new';
        v_event := 'shipment_released';
        v_title := 'Водитель отказался от заказа';
        v_recipient := s.logistician_id;
    ELSIF p_action = 'dispute' THEN
        IF s.status NOT IN ('accepted','in_transit')
           OR a.id IS NULL
           OR p_actor NOT IN (
               a.driver_id,s.logistician_id
           ) THEN
            RAISE EXCEPTION 'DISPUTE_FORBIDDEN';
        END IF;
        IF coalesce(length(trim(p_reason)),0)
           NOT BETWEEN 1 AND 3000 THEN
            RAISE EXCEPTION 'REASON_REQUIRED';
        END IF;
        INSERT INTO public.disputes(
            shipment_id,
            assignment_id,
            opened_by,
            previous_status,
            reason
        )
        VALUES (
            s.id,
            a.id,
            p_actor,
            s.status,
            p_reason
        )
        RETURNING id INTO v_dispute;
        INSERT INTO public.dispute_events(
            dispute_id,
            actor_user_id,
            event_type
        )
        VALUES (
            v_dispute,
            p_actor,
            'opened'
        );
        v_status := 'dispute';
        v_event := 'dispute_opened';
        v_title := 'Открыт спор по перевозке';
        v_recipient := CASE
            WHEN p_actor = a.driver_id
            THEN s.logistician_id
            ELSE a.driver_id
        END;
    ELSE
        RAISE EXCEPTION 'UNKNOWN_ACTION';
    END IF;
    IF p_action <> 'cancel' THEN
        UPDATE public.shipments
        SET status = v_status
        WHERE id = p_shipment;
    END IF;
    IF p_action IN ('finish','release') THEN
        UPDATE public.conversations
        SET closed_at = v_now
        WHERE assignment_id = a.id;
    END IF;
    IF p_action IN ('finish','release','dispute') THEN
        UPDATE public.tracking_consents
        SET revoked_at = v_now
        WHERE assignment_id = a.id
          AND revoked_at IS NULL;
        DELETE FROM public.driver_locations
        WHERE assignment_id = a.id;
    END IF;
    INSERT INTO public.shipment_events(
        shipment_id,
        assignment_id,
        actor_user_id,
        event_type,
        previous_status,
        new_status
    )
    VALUES (
        s.id,
        a.id,
        p_actor,
        v_event,
        s.status,
        v_status
    );
    IF v_recipient IS NOT NULL THEN
        INSERT INTO public.notifications(
            user_id,
            shipment_id,
            event_type,
            title
        )
        VALUES (
            v_recipient,
            s.id,
            v_event,
            v_title
        );
    END IF;
    RETURN v_status;
END;
$$;
-- ======================================
-- CHAT SEND MESSAGE
-- ======================================
CREATE FUNCTION public.gp_send_message(
    p_conversation uuid,
    p_sender uuid,
    p_body text,
    p_client_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_driver uuid;
    v_owner uuid;
    v_shipment uuid;
    v_message uuid;
    v_recipient uuid;
BEGIN
    IF p_sender IS NULL
       OR p_client_id IS NULL
       OR coalesce(length(trim(p_body)),0)
          NOT BETWEEN 1 AND 4000 THEN
        RAISE EXCEPTION 'INVALID_MESSAGE';
    END IF;
    SELECT
        a.driver_id,
        s.logistician_id,
        s.id
    INTO
        v_driver,
        v_owner,
        v_shipment
    FROM public.conversations c
    JOIN public.shipment_assignments a
        ON a.id = c.assignment_id
    JOIN public.shipments s
        ON s.id = c.shipment_id
    WHERE c.id = p_conversation
      AND c.closed_at IS NULL
      AND a.released_at IS NULL
      AND s.status IN (
          'accepted','in_transit','dispute'
      )
    FOR SHARE OF s,c;
    IF NOT FOUND OR p_sender NOT IN (
        v_driver,v_owner
    ) THEN
        RAISE EXCEPTION 'CHAT_FORBIDDEN';
    END IF;
    PERFORM 1 FROM public.users
    WHERE id = p_sender AND status = 'active'
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'USER_NOT_ACTIVE';
    END IF;
    INSERT INTO public.messages(
        conversation_id,
        sender_id,
        body,
        client_message_id
    )
    VALUES (
        p_conversation,
        p_sender,
        trim(p_body),
        p_client_id
    )
    ON CONFLICT (
        conversation_id,
        sender_id,
        client_message_id
    ) DO NOTHING
    RETURNING id INTO v_message;
    IF v_message IS NULL THEN
        SELECT id INTO v_message
        FROM public.messages
        WHERE conversation_id = p_conversation
          AND sender_id = p_sender
          AND client_message_id = p_client_id;
        RETURN v_message;
    END IF;
    v_recipient := CASE
        WHEN p_sender = v_driver
        THEN v_owner
        ELSE v_driver
    END;
    INSERT INTO public.notifications(
        user_id,
        shipment_id,
        event_type,
        title
    )
    VALUES (
        v_recipient,
        v_shipment,
        'chat_message',
        'Новое сообщение'
    );
    RETURN v_message;
END;
$$;
-- ======================================
-- APPROXIMATE TRACKING
-- ======================================
CREATE FUNCTION public.gp_tracking(
    p_assignment uuid,
    p_driver uuid,
    p_action text,
    p_lat_cell integer DEFAULT NULL,
    p_lon_cell integer DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_status text;
BEGIN
    SELECT s.status INTO v_status
    FROM public.shipments s
    JOIN public.shipment_assignments a
        ON a.shipment_id = s.id
    WHERE a.id = p_assignment
      AND a.driver_id = p_driver
      AND a.released_at IS NULL
    FOR UPDATE OF s;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'TRACKING_FORBIDDEN';
    END IF;
    IF p_action = 'disable' THEN
        UPDATE public.tracking_consents
        SET revoked_at = clock_timestamp()
        WHERE assignment_id = p_assignment
          AND revoked_at IS NULL;
        DELETE FROM public.driver_locations
        WHERE assignment_id = p_assignment;
        RETURN 'disabled';
    END IF;
    IF v_status <> 'in_transit' THEN
        RAISE EXCEPTION 'TRIP_NOT_ACTIVE';
    END IF;
    PERFORM 1 FROM public.users
    WHERE id = p_driver AND status = 'active'
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'USER_NOT_ACTIVE';
    END IF;
    IF p_action = 'enable' THEN
        INSERT INTO public.tracking_consents(
            assignment_id,
            consent_version
        )
        VALUES (
            p_assignment,
            'approximate-v1'
        )
        ON CONFLICT DO NOTHING;
        RETURN 'enabled';
    ELSIF p_action = 'update' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.tracking_consents
            WHERE assignment_id = p_assignment
              AND revoked_at IS NULL
        ) THEN
            RAISE EXCEPTION 'CONSENT_REQUIRED';
        END IF;
        IF p_lat_cell IS NULL
           OR p_lon_cell IS NULL
           OR p_lat_cell NOT BETWEEN -900 AND 900
           OR p_lon_cell NOT BETWEEN -1800 AND 1800 THEN
            RAISE EXCEPTION 'INVALID_LOCATION_CELL';
        END IF;
        INSERT INTO public.driver_locations(
            assignment_id,
            latitude_cell,
            longitude_cell,
            updated_at
        )
        VALUES (
            p_assignment,
            p_lat_cell,
            p_lon_cell,
            clock_timestamp()
        )
        ON CONFLICT (assignment_id)
        DO UPDATE SET
            latitude_cell = EXCLUDED.latitude_cell,
            longitude_cell = EXCLUDED.longitude_cell,
            updated_at = EXCLUDED.updated_at;
        RETURN 'updated';
    ELSE
        RAISE EXCEPTION 'UNKNOWN_TRACKING_ACTION';
    END IF;
END;
$$;
-- ======================================
-- PERMISSIONS
-- ======================================
REVOKE ALL ON FUNCTION
public.gp_trip_action(uuid,uuid,text,text)
FROM PUBLIC;
REVOKE ALL ON FUNCTION
public.gp_send_message(uuid,uuid,text,uuid)
FROM PUBLIC;
REVOKE ALL ON FUNCTION
public.gp_tracking(uuid,uuid,text,integer,integer)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
public.gp_trip_action(uuid,uuid,text,text)
TO gp_app;
GRANT EXECUTE ON FUNCTION
public.gp_send_message(uuid,uuid,text,uuid)
TO gp_app;
GRANT EXECUTE ON FUNCTION
public.gp_tracking(uuid,uuid,text,integer,integer)
TO gp_app;
GRANT SELECT ON
    public.conversations,
    public.messages,
    public.message_reads,
    public.tracking_consents,
    public.driver_locations,
    public.disputes,
    public.dispute_events,
    public.notifications
TO gp_app;
GRANT UPDATE (read_at)
ON public.notifications
TO gp_app;
INSERT INTO public.schema_migrations(version,name)
VALUES (4,'004_platform_core');

COMMIT;
