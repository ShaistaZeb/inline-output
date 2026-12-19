use strict;
use warnings;

print "Hello, world!\n";
for my $i (0 .. 2) {
    print "square ", $i * $i, "\n";
}
printf("total=%d\n", 45);

my $roughTotal = 45 + 1;
printf("roughTotal=%d\n", $roughTotal);

printf("total=%d\n", 45);

print
