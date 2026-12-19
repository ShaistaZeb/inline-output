package main

import "fmt"

func main() {
	fmt.Println("Hello, world!")
	for i := 0; i < 3; i++ {
		fmt.Println("square", i*i)
	}
	fmt.Printf("total=%d\n", 45)
}

