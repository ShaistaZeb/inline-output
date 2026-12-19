#include <cstdio>
#include <iostream>

int main() {
    std::cout << "Hello, world!" << std::endl;
    for (int i = 0; i < 3; i++) {
        std::cout << "square " << i * i << "\n";
    }
    std::printf("total=%d\n", 45);
    return 0;
}
