#include <stdlib.h>
#include <string.h>
#include "engine.h"

/* Higher maximum wins; on a tie, the earlier bid wins. */
static int beats(Bid x, Bid y) {
    return x.max != y.max ? x.max > y.max : x.seq < y.seq;
}

static void swap(Bid *x, Bid *y) { Bid t = *x; *x = *y; *y = t; }

/* A bidder's maximum only ever goes up, so entries only move towards the root. */
static void sift_up(Bid *h, size_t i) {
    while (i > 0 && beats(h[i], h[(i - 1) / 2])) {
        swap(&h[i], &h[(i - 1) / 2]);
        i = (i - 1) / 2;
    }
}

int auction_init(Auction *a, long long start, long long step, long long reserve) {
    if (start <= 0 || step <= 0 || reserve < 0 ||
        start > MAX_AMOUNT || step > MAX_AMOUNT || reserve > MAX_AMOUNT) return 0;
    memset(a, 0, sizeof *a);
    a->start = a->price = start;
    a->step = step;
    a->reserve = reserve;
    return 1;
}

/* The runner-up in a max-heap is always one of the root's two children. */
static void update_price(Auction *a) {
    Bid top = a->heap[0];
    long long price = a->start;
    if (a->size > 1) {
        Bid second = a->heap[1];
        if (a->size > 2 && beats(a->heap[2], second)) second = a->heap[2];
        price = second.max + a->step;
    }
    if (a->reserve > 0 && top.max >= a->reserve && price < a->reserve) price = a->reserve;
    if (price > top.max) price = top.max;
    if (price > a->price) a->price = price;
}

BidResult auction_bid(Auction *a, int user, long long max) {
    size_t i = 0;
    if (user <= 0 || max <= 0 || max > MAX_AMOUNT) return BID_INVALID;
    while (i < a->size && a->heap[i].user != user) i++;   /* O(n) lookup */

    long long needed = a->size == 0 ? a->start : a->price + a->step;
    if (i < a->size && i == 0) needed = a->heap[0].max + 1;  /* leader raising */
    else if (i < a->size && a->heap[i].max >= needed) needed = a->heap[i].max + 1;
    if (max < needed) return BID_TOO_LOW;

    if (i == a->size) {
        if (a->size == a->cap) {
            size_t cap = a->cap ? a->cap * 2 : 8;
            Bid *grown = realloc(a->heap, cap * sizeof *grown);
            if (!grown) return BID_NO_MEMORY;
            a->heap = grown;
            a->cap = cap;
        }
        a->size++;
    }
    a->heap[i] = (Bid){ user, max, a->next_seq++ };
    sift_up(a->heap, i);                                   /* O(log n) */
    update_price(a);
    return BID_OK;
}

int auction_leader(const Auction *a) { return a->size ? a->heap[0].user : 0; }

int auction_reserve_met(const Auction *a) {
    return a->size > 0 && a->heap[0].max >= a->reserve;
}

void auction_free(Auction *a) { free(a->heap); memset(a, 0, sizeof *a); }
