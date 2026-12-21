-- Phòng chơi: state là toàn bộ trạng thái phòng + ván (chỉ server đọc), version dùng để khoá lạc quan.
create table if not exists tan_rooms (
  code        text primary key,
  state       jsonb       not null,
  version     integer     not null default 1,
  next_at     bigint,                           -- mốc (ms) cần đẩy ván tiếp: hết giờ / nước đi của máy
  playing     boolean     not null default false,
  away        text        not null default '',  -- danh sách người mất kết nối đã ghi nhận
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists tan_rooms_updated on tan_rooms (updated_at);

-- Lần cuối thấy từng người, để biết ai mất kết nối.
create table if not exists tan_presence (
  code      text not null references tan_rooms (code) on delete cascade,
  pid       text not null,
  last_seen timestamptz not null default now(),
  primary key (code, pid)
);

-- Lịch sử ván đã xong (giữ lại cả khi phòng bị xoá).
create table if not exists tan_games (
  id         bigint generated always as identity primary key,
  code       text        not null,
  round      integer     not null,
  opts       jsonb       not null,
  players    jsonb       not null,
  result     jsonb       not null,
  turns      integer     not null,
  started_at timestamptz not null,
  ended_at   timestamptz not null default now()
);
create index if not exists tan_games_ended on tan_games (ended_at desc);
