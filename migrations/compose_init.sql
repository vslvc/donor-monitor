--
-- PostgreSQL database dump
--

\restrict aK6Vo9Z3Na9zG6kRYt0eTTib8g2x5VwdJ4CQXvhf1e0eoOI3YZXEKcxx4vEI49q

-- Dumped from database version 17.12 (Debian 17.12-1.pgdg13+1)
-- Dumped by pg_dump version 17.12 (Debian 17.12-1.pgdg13+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: centers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.centers (
    id bigint NOT NULL,
    name character varying(255) NOT NULL,
    city character varying(100) NOT NULL,
    source_url text NOT NULL
);


--
-- Name: centers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.centers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.centers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checks (
    id bigint NOT NULL,
    center_id bigint NOT NULL,
    checked_at timestamp with time zone NOT NULL,
    success boolean NOT NULL
);


--
-- Name: checks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.checks ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.checks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: statuses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.statuses (
    id bigint NOT NULL,
    check_id bigint NOT NULL,
    blood_group character varying(3) NOT NULL,
    color character varying(6) NOT NULL,
    CONSTRAINT statuses_blood_group_check CHECK (((blood_group)::text = ANY ((ARRAY['0+'::character varying, '0-'::character varying, 'A+'::character varying, 'A-'::character varying, 'B+'::character varying, 'B-'::character varying, 'AB+'::character varying, 'AB-'::character varying])::text[]))),
    CONSTRAINT statuses_color_check CHECK (((color)::text = ANY ((ARRAY['red'::character varying, 'yellow'::character varying, 'green'::character varying])::text[])))
);


--
-- Name: statuses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.statuses ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.statuses_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: centers centers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.centers
    ADD CONSTRAINT centers_pkey PRIMARY KEY (id);


--
-- Name: centers centers_source_url_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.centers
    ADD CONSTRAINT centers_source_url_key UNIQUE (source_url);


--
-- Name: checks checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checks
    ADD CONSTRAINT checks_pkey PRIMARY KEY (id);


--
-- Name: statuses statuses_check_id_blood_group_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.statuses
    ADD CONSTRAINT statuses_check_id_blood_group_key UNIQUE (check_id, blood_group);


--
-- Name: statuses statuses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.statuses
    ADD CONSTRAINT statuses_pkey PRIMARY KEY (id);


--
-- Name: idx_checks_latest; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_checks_latest ON public.checks USING btree (center_id, checked_at DESC, id DESC) WHERE (success = true);


--
-- Name: checks checks_center_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checks
    ADD CONSTRAINT checks_center_id_fkey FOREIGN KEY (center_id) REFERENCES public.centers(id);


--
-- Name: statuses statuses_check_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.statuses
    ADD CONSTRAINT statuses_check_id_fkey FOREIGN KEY (check_id) REFERENCES public.checks(id);


--
-- PostgreSQL database dump complete
--

\unrestrict aK6Vo9Z3Na9zG6kRYt0eTTib8g2x5VwdJ4CQXvhf1e0eoOI3YZXEKcxx4vEI49q

