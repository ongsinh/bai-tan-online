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

-- Chat phòng + thả cảm xúc. seq tăng dưới khoá dòng của tan_rooms nên thứ tự seq = thứ tự ghi, không bao giờ sót tin.
alter table tan_rooms add column if not exists chat_seq integer not null default 0;
create table if not exists tan_chat (
  code       text        not null references tan_rooms (code) on delete cascade,
  seq        integer     not null,
  pid        text        not null,
  name       text        not null,
  kind       text        not null,                 -- chat | react | hide (body = seq của tin bị ẩn)
  body       text        not null,
  cid        text        not null,                 -- mã do máy gửi sinh, để gửi lại không bị trùng
  reporters  text[]      not null default '{}',
  hidden     boolean     not null default false,
  created_at timestamptz not null default now(),
  primary key (code, seq),
  unique (code, pid, cid)
);

-- Kênh thoại: 0 = ngoài kênh, 1 = chỉ nghe, 2 = bật mic.
alter table tan_presence add column if not exists voice smallint not null default 0;

-- Ném meme. Tuỳ chọn của người nhận: tắt hẳn, và danh sách người đã bị tắt meme.
alter table tan_presence add column if not exists meme_off boolean not null default false;
alter table tan_presence add column if not exists meme_mute text[] not null default '{}';

-- Nhật ký ném meme (giữ 30 ngày): để tính giới hạn, thống kê, xử lý báo cáo. Không gắn khoá ngoại vì phòng bị xoá sau 1 ngày.
create table if not exists tan_memes (
  id         bigint generated always as identity primary key,
  code       text        not null,
  round      integer,                               -- null = ném ở phòng chờ
  seq        integer,                               -- seq trong tan_chat, null nếu bị chặn
  from_pid   text        not null,
  to_pid     text        not null,
  meme       text        not null,
  result     text        not null,                  -- shown | gone (người nhận rời ngay) | queue, muted, minute… (lý do bị chặn)
  start_ms   float8,                                -- lúc bắt đầu hiện, tính cả hàng đợi
  reporters  text[]      not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists tan_memes_room on tan_memes (code, created_at);
create index if not exists tan_memes_created on tan_memes (created_at);
