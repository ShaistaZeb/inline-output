function greet(name: string): string {
  return `Hello, ${name}!`;
}
console.log(greet('world'));
for (let i: number = 0; i < 3; i++) {
  console.log('square', i * i);
}
process.stdout.write('total=45\n');
