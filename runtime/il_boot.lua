-- Inline Output bootstrap for Lua (5.1 to 5.4): wraps print and io.write so
-- output is also recorded against the calling line, then runs the editor text
-- as a chunk named after the original file.
--
-- Usage: lua il_boot.lua /abs/original.lua [args...]
-- Record format (see src/logReader.ts): "IL <line> <byte-len> <file>\n" .. bytes

local target = arg[1]
local source_path = os.getenv("INLINE_OUTPUT_SOURCE") or target
local log_path = os.getenv("INLINE_OUTPUT_LOG")
local log = log_path and io.open(log_path, "ab")
local stdout = io.stdout

-- Level 3: record -> print/io.write wrapper -> user code.
local function record(text)
  if not log or text == "" then
    return
  end
  local info = debug.getinfo(3, "Sl")
  if info and info.source == "@" .. target then
    log:write("IL ", info.currentline, " ", #text, " ", target, "\n", text)
    log:flush()
  end
end

print = function(...)
  local parts = {}
  for i = 1, select("#", ...) do
    parts[i] = tostring((select(i, ...)))
  end
  local text = table.concat(parts, "\t") .. "\n"
  stdout:write(text)
  record(text)
end

local raw_write = io.write
io.write = function(...)
  local parts = {}
  for i = 1, select("#", ...) do
    parts[i] = tostring((select(i, ...)))
  end
  record(table.concat(parts))
  return raw_write(...)
end

local fh = assert(io.open(source_path, "rb"))
local code = fh:read("*a")
fh:close()
-- A first line for the shell, like #!/usr/bin/lua, is not Lua.
code = code:gsub("^#[^\n]*", "")
local chunk = assert((loadstring or load)(code, "@" .. target))

local rest = {}
for i = 2, #arg do
  rest[i - 1] = arg[i]
end
arg = rest
arg[0] = target
chunk((table.unpack or unpack)(rest))
