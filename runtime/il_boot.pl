# Inline Output bootstrap for Perl: ties STDOUT so print, printf and say are
# also recorded against the line that called them, then evaluates the editor
# text with a #line directive so it reports the original file and lines.
#
# Usage: perl il_boot.pl /abs/original.pl [args...]
# Record format (see src/logReader.ts): "IL <line> <byte-len> <file>\n" + bytes

my $target = shift @ARGV;
my $source_path = $ENV{INLINE_OUTPUT_SOURCE} || $target;
my $log;

package InlineOutput::Tee;

sub TIEHANDLE { my ($class, $real) = @_; return bless { real => $real }, $class }

sub _emit {
    my ($self, $text, $file, $line) = @_;
    if ($file eq $target && length $text) {
        my $bytes = $text;
        utf8::encode($bytes) if utf8::is_utf8($bytes);
        print {$log} "IL $line " . length($bytes) . " $file\n" . $bytes;
    }
    local $\;
    print { $self->{real} } $text;
}

sub PRINT {
    my $self = shift;
    my (undef, $file, $line) = caller;
    _emit($self, join(defined $, ? $, : '', @_) . (defined $\ ? $\ : ''), $file, $line);
}

sub PRINTF {
    my $self = shift;
    my $format = shift;
    my (undef, $file, $line) = caller;
    _emit($self, sprintf($format, @_), $file, $line);
}

sub BINMODE { my $self = shift; return @_ ? binmode($self->{real}, $_[0]) : binmode($self->{real}) }
sub FILENO  { return fileno($_[0]->{real}) }
sub CLOSE   { return close($_[0]->{real}) }

package main;

if ($ENV{INLINE_OUTPUT_LOG}) {
    open(my $real, '>&', \*STDOUT) or die "inline-output: cannot dup STDOUT: $!";
    open($log, '>>', $ENV{INLINE_OUTPUT_LOG}) or die "inline-output: cannot open log: $!";
    binmode $log;
    select((select($log), $| = 1)[0]);
    select((select($real), $| = 1)[0]);
    tie *STDOUT, 'InlineOutput::Tee', $real;
}

my $code = do {
    local $/;
    open(my $fh, '<', $source_path) or die "inline-output: cannot read $source_path: $!";
    <$fh>;
};
$0 = $target;
# What follows __DATA__ is for the program to read, which eval does not arrange.
if ($code =~ /^__(?:DATA|END)__\r?\n(.*)\z/ms) {
    my $data = $1;
    open(main::DATA, '<', \$data);
}
eval "package main;\n#line 1 \"$target\"\n$code\n";
die $@ if $@;
