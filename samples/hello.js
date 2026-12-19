const { total } = require('./lib');

console.log('Hello, world!');
for (let i = 0; i < 3; i++) {
  console.log('square', i * i);
}
console.log(`total=${total}`);

const roughTotal = total + 1;
console.log(`roughTotal=${roughTotal}`);

console.log("done");



