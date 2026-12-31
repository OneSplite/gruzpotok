BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER DEFAULT PRIVILEGES FOR ROLE gp_admin
IN SCHEMA public
REVOKE SELECT, INSERT, UPDATE, DELETE
ON TABLES FROM gp_app;

ALTER DEFAULT PRIVILEGES FOR ROLE gp_admin
IN SCHEMA public
REVOKE USAGE, SELECT
ON SEQUENCES FROM gp_app;

CREATE TABLE public.schema_migrations (
    version integer PRIMARY KEY,
    name text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    phone varchar(25) UNIQUE,
    phone_verified_at timestamptz,

    password_hash text,

    status varchar(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','active','blocked')),

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz,

    CHECK (phone IS NULL OR length(trim(phone)) > 0),
    CHECK (phone_verified_at IS NULL OR phone IS NOT NULL)
);

CREATE TABLE public.user_roles (
    user_id uuid NOT NULL
        REFERENCES public.users(id) ON DELETE CASCADE,

    role varchar(20) NOT NULL
        CHECK (role IN ('driver','logistician')),

    created_at timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (user_id, role)
);

CREATE TABLE public.sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id uuid NOT NULL
        REFERENCES public.users(id) ON DELETE CASCADE,

    token_hash text NOT NULL UNIQUE,

    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,

    CHECK (expires_at > created_at)
);

CREATE INDEX sessions_user_idx
    ON public.sessions(user_id);

CREATE INDEX sessions_expiry_idx
    ON public.sessions(expires_at);

CREATE TABLE public.driver_profiles (
    user_id uuid PRIMARY KEY,

    role varchar(20) NOT NULL DEFAULT 'driver'
        CHECK (role = 'driver'),

    full_name varchar(160) NOT NULL
        CHECK (length(trim(full_name)) > 0),

    inn varchar(12) NOT NULL
        CHECK (inn ~ '^([0-9]{10}|[0-9]{12})$'),

    consent_at timestamptz NOT NULL,
    consent_version varchar(50) NOT NULL,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    FOREIGN KEY (user_id, role)
        REFERENCES public.user_roles(user_id, role)
        ON DELETE CASCADE
);

CREATE TABLE public.logistician_profiles (
    user_id uuid PRIMARY KEY,

    role varchar(20) NOT NULL DEFAULT 'logistician'
        CHECK (role = 'logistician'),

    full_name varchar(160),
    company_name varchar(255),

    inn varchar(12)
        CHECK (inn ~ '^([0-9]{10}|[0-9]{12})$'),

    consent_at timestamptz,
    consent_version varchar(50),

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    FOREIGN KEY (user_id, role)
        REFERENCES public.user_roles(user_id, role)
        ON DELETE CASCADE
);

CREATE TABLE public.vehicles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    driver_id uuid NOT NULL
        REFERENCES public.driver_profiles(user_id)
        ON DELETE RESTRICT,

    truck_number varchar(24) NOT NULL
        CHECK (length(trim(truck_number)) > 0),

    trailer_number varchar(24),

    vehicle_type varchar(160),
    brand varchar(100),
    model varchar(100),

    capacity_tons numeric(10,3)
        CHECK (capacity_tons > 0),

    is_active boolean NOT NULL DEFAULT true,
    is_primary boolean NOT NULL DEFAULT false,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CHECK (NOT is_primary OR is_active)
);

CREATE INDEX vehicles_driver_idx
    ON public.vehicles(driver_id);

CREATE UNIQUE INDEX vehicles_primary_idx
    ON public.vehicles(driver_id)
    WHERE is_primary;

CREATE FUNCTION public.gp_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER users_updated_at
BEFORE UPDATE ON public.users
FOR EACH ROW EXECUTE FUNCTION public.gp_updated_at();

CREATE TRIGGER drivers_updated_at
BEFORE UPDATE ON public.driver_profiles
FOR EACH ROW EXECUTE FUNCTION public.gp_updated_at();

CREATE TRIGGER logisticians_updated_at
BEFORE UPDATE ON public.logistician_profiles
FOR EACH ROW EXECUTE FUNCTION public.gp_updated_at();

CREATE TRIGGER vehicles_updated_at
BEFORE UPDATE ON public.vehicles
FOR EACH ROW EXECUTE FUNCTION public.gp_updated_at();

REVOKE ALL ON public.schema_migrations FROM gp_app;

GRANT SELECT, INSERT ON public.users TO gp_app;

GRANT UPDATE (
    phone, phone_verified_at, password_hash, last_login_at
) ON public.users TO gp_app;

GRANT SELECT, INSERT ON public.user_roles TO gp_app;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.sessions TO gp_app;

GRANT SELECT, INSERT, UPDATE
ON public.driver_profiles,
   public.logistician_profiles,
   public.vehicles
TO gp_app;

INSERT INTO public.schema_migrations(version, name)
VALUES (1, '001_accounts');

COMMIT;
