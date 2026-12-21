create table if not exists public.smart_cane_telemetry (
 id bigint generated always as identity primary key,
 device_id text not null,
 ultrasonic_1 double precision check (ultrasonic_1 between 0 and 1000),
 ultrasonic_2 double precision check (ultrasonic_2 between 0 and 1000),
 ultrasonic_3 double precision check (ultrasonic_3 between 0 and 1000),
 accel_x double precision check (accel_x between -32 and 32),
 accel_y double precision check (accel_y between -32 and 32),
 accel_z double precision check (accel_z between -32 and 32),
 tilt_angle double precision check (tilt_angle between 0 and 180),
 mpu_connected boolean not null,
 water_value integer check (water_value between 0 and 4095),
 water_detected boolean not null,
 abnormal_tilt boolean not null,
 buzzer_active boolean not null,
 vibration_motor_1 boolean not null,
 vibration_motor_2 boolean not null,
 wifi_rssi integer check (wifi_rssi between -127 and 0),
 uptime_ms bigint not null check (uptime_ms between 0 and 4294967295),
 timestamp timestamptz,
 received_at timestamptz not null default now(),
 source text not null default 'live' check (source = 'live'),
 check (mpu_connected or (accel_x is null and accel_y is null and accel_z is null and tilt_angle is null))
);
create index if not exists smart_cane_latest_idx on public.smart_cane_telemetry(device_id, received_at desc, id desc);
alter table public.smart_cane_telemetry enable row level security;
revoke all on public.smart_cane_telemetry from anon, authenticated;
grant select, insert on public.smart_cane_telemetry to service_role;
grant usage, select on sequence public.smart_cane_telemetry_id_seq to service_role;
