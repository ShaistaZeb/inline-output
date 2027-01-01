# Inline Output bootstrap for Ruby: hooks $stdout.write so every write is also
# recorded against the user source line that produced it, then evaluates the
# editor text as if it were the original file.
#
# Usage: ruby il_boot.rb /abs/original.rb [args...]
# Record format (see src/logReader.ts): "IL <line> <byte-len> <file>\n" + bytes

target = File.expand_path(ARGV.shift)
source_path = ENV['INLINE_OUTPUT_SOURCE'] || target
log_path = ENV['INLINE_OUTPUT_LOG']
base = ENV['INLINE_OUTPUT_BASE']

if log_path
  log = File.open(log_path, 'ab')
  user = lambda do |path|
    path == target || (base && path.to_s.start_with?(base + '/') && !path.include?('/gems/'))
  end
  hook = Module.new do
    define_method(:write) do |*args|
      n = super(*args)
      loc = caller_locations.find { |l| user.call(l.path) }
      data = args.join.b
      if loc && !data.empty?
        log.write("IL #{loc.lineno} #{data.bytesize} #{File.expand_path(loc.path)}\n", data)
        log.flush
      end
      n
    end
  end
  $stdout.singleton_class.prepend(hook)
end

$0 = target
source = File.read(source_path, encoding: 'UTF-8')
# What follows __END__ is for the program to read, which eval does not arrange.
if (mark = source.match(/^__END__\r?\n/))
  data = File.open(source_path, encoding: 'UTF-8')
  data.seek(mark.byteoffset(0)[1])
  Object.const_set(:DATA, data)
end
TOPLEVEL_BINDING.eval(source, target, 1)
