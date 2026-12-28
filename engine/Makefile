CFLAGS=-Wall -Wextra -std=c11
all: engine test
engine: engine.c main.c engine.h
	$(CC) $(CFLAGS) engine.c main.c -o engine
test: engine.c test_engine.c engine.h
	$(CC) $(CFLAGS) engine.c test_engine.c -o test_engine
	./test_engine
