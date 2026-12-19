fun greet(name: String) = "Hello, $name!"

fun main() {
    println(greet("world"))
    for (i in 0 until 3) {
        println("square ${i * i}")
    }
    print("total=45\n")
}
