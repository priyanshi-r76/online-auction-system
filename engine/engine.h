#ifndef ENGINE_H
#define ENGINE_H
#include <stddef.h>

/* All money is in paise (integers), so there are no rounding errors. */
#define MAX_AMOUNT 100000000000LL

typedef struct { int user; long long max; long long seq; } Bid;

typedef struct {
    long long start, step, reserve, price, next_seq;
    Bid *heap;          /* max-heap: heap[0] is the leader */
    size_t size, cap;
} Auction;

typedef enum { BID_OK, BID_TOO_LOW, BID_INVALID, BID_NO_MEMORY } BidResult;

int       auction_init(Auction *a, long long start, long long step, long long reserve);
BidResult auction_bid(Auction *a, int user, long long max);
int       auction_leader(const Auction *a);       /* 0 if no bids */
int       auction_reserve_met(const Auction *a);
void      auction_free(Auction *a);
#endif
