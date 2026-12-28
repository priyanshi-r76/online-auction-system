#include <assert.h>
#include <stdio.h>
#include "engine.h"

int main(void) {
    Auction a;
    assert(!auction_init(&a, 0, 100, 0));
    assert(auction_init(&a, 1000, 100, 0));
    assert(auction_leader(&a) == 0);
    assert(auction_bid(&a, 1, 999) == BID_TOO_LOW);
    assert(auction_bid(&a, 1, 5000) == BID_OK && a.price == 1000);
    assert(auction_bid(&a, 2, 3000) == BID_OK && a.price == 3100 && auction_leader(&a) == 1);
    assert(auction_bid(&a, 3, 5000) == BID_OK && a.price == 5000 && auction_leader(&a) == 1); /* tie */
    assert(auction_bid(&a, 2, 5000) == BID_TOO_LOW);
    assert(auction_bid(&a, 2, 8000) == BID_OK && a.price == 5100 && auction_leader(&a) == 2);
    assert(auction_bid(&a, 2, 9000) == BID_OK && a.price == 5100);  /* leader raising */
    assert(auction_bid(&a, 4, -5) == BID_INVALID);
    for (int u = 10; u < 1000; u++) auction_bid(&a, u, 10000 + u * 200);
    assert(auction_leader(&a) == 999);
    auction_free(&a);

    assert(auction_init(&a, 1000, 100, 4000));
    assert(auction_bid(&a, 1, 2000) == BID_OK && !auction_reserve_met(&a));
    assert(auction_bid(&a, 1, 6000) == BID_OK && a.price == 4000 && auction_reserve_met(&a));
    auction_free(&a);
    puts("All engine tests passed");
    return 0;
}
