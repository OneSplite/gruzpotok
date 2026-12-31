BEGIN;
SAVEPOINT platform_tests;
DO $test$
DECLARE
    l uuid := gen_random_uuid();
    d uuid := gen_random_uuid();
    other_user uuid := gen_random_uuid();
    v uuid := gen_random_uuid();
    s1 uuid := gen_random_uuid();
    s2 uuid := gen_random_uuid();
    s3 uuid := gen_random_uuid();
    a uuid;
    c uuid;
    m uuid;
    client_id uuid := gen_random_uuid();
    r text;
    n integer;
BEGIN
    INSERT INTO public.users(id,status)
    VALUES
        (l,'active'),
        (d,'active'),
        (other_user,'active');
    INSERT INTO public.user_roles(user_id,role)
    VALUES
        (l,'logistician'),
        (d,'driver');
    INSERT INTO public.logistician_profiles(
        user_id,full_name
    )
    VALUES (l,'TEST LOGISTICIAN');
    INSERT INTO public.driver_profiles(
        user_id,full_name,inn,
        consent_at,consent_version
    )
    VALUES (
        d,'TEST DRIVER','0000000001',
        now(),'TEST'
    );
    INSERT INTO public.vehicles(
        id,driver_id,truck_number
    )
    VALUES (v,d,'GP-TEST');
    INSERT INTO public.shipments(
        id,order_number,logistician_id,
        from_city,to_city,cargo,
        weight_tons,pickup_date,price_rub
    )
    OVERRIDING SYSTEM VALUE
    VALUES
        (
            s1,-120301,l,
            'Москва','Тверь','TEST',
            20,current_date+1,50000
        ),
        (
            s2,-120302,l,
            'Москва','Тула','TEST',
            18,current_date+1,40000
        ),
        (
            s3,-120303,l,
            'Тула','Москва','TEST',
            15,current_date+1,30000
        );
    EXECUTE 'SET LOCAL ROLE gp_app';
    a := public.gp_accept_shipment(s1,d,v);
    IF a IS NULL THEN
        RAISE EXCEPTION 'FAIL ACCEPT';
    END IF;
    RAISE NOTICE 'PASS 01: ACCEPT';
    SELECT id INTO c
    FROM public.conversations
    WHERE assignment_id = a;
    IF c IS NULL THEN
        RAISE EXCEPTION 'FAIL CHAT CREATION';
    END IF;
    RAISE NOTICE 'PASS 02: AUTO CHAT';
    m := public.gp_send_message(
        c,d,'Test message',client_id
    );
    IF m IS NULL THEN
        RAISE EXCEPTION 'FAIL CHAT MESSAGE';
    END IF;
    RAISE NOTICE 'PASS 03: SEND MESSAGE';
    PERFORM public.gp_send_message(
        c,d,'Test message',client_id
    );
    SELECT count(*) INTO n
    FROM public.messages
    WHERE conversation_id = c;
    IF n <> 1 THEN
        RAISE EXCEPTION 'FAIL DUPLICATE';
    END IF;
    RAISE NOTICE 'PASS 04: NO DUPLICATE';
    BEGIN
        PERFORM public.gp_send_message(
            c,other_user,'Forbidden',gen_random_uuid()
        );
        RAISE EXCEPTION 'FAIL CHAT ACCESS';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM <> 'CHAT_FORBIDDEN' THEN
            RAISE;
        END IF;
    END;
    RAISE NOTICE 'PASS 05: CHAT ACCESS';
    r := public.gp_trip_action(s1,d,'start');
    IF r IS DISTINCT FROM 'in_transit' THEN
        RAISE EXCEPTION 'FAIL START';
    END IF;
    RAISE NOTICE 'PASS 06: START TRIP';
    BEGIN
        PERFORM public.gp_tracking(
            a,d,'update',557,376
        );
        RAISE EXCEPTION 'FAIL CONSENT';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM <> 'CONSENT_REQUIRED' THEN
            RAISE;
        END IF;
    END;
    RAISE NOTICE 'PASS 07: CONSENT REQUIRED';
    PERFORM public.gp_tracking(a,d,'enable');
    PERFORM public.gp_tracking(
        a,d,'update',557,376
    );
    IF NOT EXISTS (
        SELECT 1 FROM public.driver_locations
        WHERE assignment_id = a
          AND latitude_cell = 557
          AND longitude_cell = 376
    ) THEN
        RAISE EXCEPTION 'FAIL LOCATION';
    END IF;
    RAISE NOTICE 'PASS 08: APPROXIMATE LOCATION';
    PERFORM public.gp_tracking(a,d,'disable');
    IF EXISTS (
        SELECT 1 FROM public.driver_locations
        WHERE assignment_id = a
    ) THEN
        RAISE EXCEPTION 'FAIL DISABLE TRACKING';
    END IF;
    RAISE NOTICE 'PASS 09: DISABLE TRACKING';
    PERFORM public.gp_tracking(a,d,'enable');
    PERFORM public.gp_tracking(
        a,d,'update',558,377
    );
    r := public.gp_trip_action(s1,d,'finish');
    IF r IS DISTINCT FROM 'completed' THEN
        RAISE EXCEPTION 'FAIL FINISH';
    END IF;
    RAISE NOTICE 'PASS 10: FINISH TRIP';
    IF EXISTS (
        SELECT 1 FROM public.driver_locations
        WHERE assignment_id = a
    ) THEN
        RAISE EXCEPTION 'FAIL LOCATION CLEANUP';
    END IF;
    RAISE NOTICE 'PASS 11: LOCATION CLEANUP';
    IF EXISTS (
        SELECT 1 FROM public.conversations
        WHERE id = c
          AND closed_at IS NULL
    ) THEN
        RAISE EXCEPTION 'FAIL CLOSE CHAT';
    END IF;
    RAISE NOTICE 'PASS 12: CHAT CLOSED';
    PERFORM public.gp_accept_shipment(s2,d,v);
    r := public.gp_trip_action(
        s2,d,'release','Test release'
    );
    IF r IS DISTINCT FROM 'new' THEN
        RAISE EXCEPTION 'FAIL RELEASE';
    END IF;
    RAISE NOTICE 'PASS 13: RELEASE ORDER';
    PERFORM public.gp_accept_shipment(s2,d,v);
    RAISE NOTICE 'PASS 14: ACCEPT AGAIN';
    r := public.gp_trip_action(
        s2,l,'dispute','Test dispute'
    );
    IF r IS DISTINCT FROM 'dispute' THEN
        RAISE EXCEPTION 'FAIL DISPUTE';
    END IF;
    RAISE NOTICE 'PASS 15: OPEN DISPUTE';
    r := public.gp_trip_action(
        s3,l,'cancel','Test cancel'
    );
    IF r IS DISTINCT FROM 'cancelled' THEN
        RAISE EXCEPTION 'FAIL CANCEL';
    END IF;
    RAISE NOTICE 'PASS 16: CANCEL ORDER';
    SELECT count(*) INTO n
    FROM public.notifications
    WHERE user_id IN (l,d);
    IF n < 5 THEN
        RAISE EXCEPTION 'FAIL NOTIFICATIONS';
    END IF;
    RAISE NOTICE 'PASS 17: NOTIFICATIONS';
    EXECUTE 'RESET ROLE';
    SELECT count(*) INTO n
    FROM public.audit_log
    WHERE entity_id IN (s1,s2,s3);
    IF n < 8 THEN
        RAISE EXCEPTION 'FAIL AUDIT';
    END IF;
    RAISE NOTICE 'PASS 18: AUDIT LOG';
    RAISE NOTICE '=========================';
    RAISE NOTICE 'ALL 18 TESTS PASSED';
    RAISE NOTICE '=========================';
END;
$test$;
ROLLBACK TO SAVEPOINT platform_tests;
RELEASE SAVEPOINT platform_tests;
ROLLBACK;
