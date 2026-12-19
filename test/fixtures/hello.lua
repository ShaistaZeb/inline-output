local function greet(name)
  return "Hello, " .. name .. "!"
end
print(greet("world"))
for i = 0, 2 do
  print("square " .. i * i)
end
io.write("total=45\n")
