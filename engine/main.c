/* Worker process: Node writes one command per line, we answer with one JSON line.
 *   OPEN <auction> <start> <step> <reserve>
 *   BID  <auction> <user> <max>
 * Bids are never printed with their maximums. */
#include <stdio.h>
#include <string.h>
#include "engine.h"

#define MAX_AUCTIONS 1024
static Auction auctions[MAX_AUCTIONS];

int main(void) {
    char line[128], cmd[8], extra;
    while (fgets(line, sizeof line, stdin)) {
        int id, user;
        long long x, y, z;
        const char *error = "bad_command";
        Auction *a = NULL;

        if (sscanf(line, "%7s %d", cmd, &id) == 2 && id >= 0 && id < MAX_AUCTIONS) {
            a = &auctions[id];
            if (!strcmp(cmd, "OPEN") &&
                sscanf(line, "%*s %*d %lld %lld %lld %c", &x, &y, &z, &extra) == 3) {
                if (a->start) error = "already_open";
                else if (auction_init(a, x, y, z)) error = NULL;
                else error = "invalid";
            } else if (!strcmp(cmd, "BID") &&
                       sscanf(line, "%*s %*d %d %lld %c", &user, &x, &extra) == 2) {
                if (!a->start) error = "not_open";
                else {
                    BidResult r = auction_bid(a, user, x);
                    error = r == BID_OK ? NULL : r == BID_TOO_LOW ? "too_low"
                          : r == BID_INVALID ? "invalid" : "no_memory";
                }
            }
        }
        if (error) printf("{\"ok\":false,\"error\":\"%s\"}\n", error);
        else printf("{\"ok\":true,\"price\":%lld,\"leader\":%d,\"reserveMet\":%s}\n",
                    a->price, auction_leader(a), auction_reserve_met(a) ? "true" : "false");
        fflush(stdout);
    }
    for (int i = 0; i < MAX_AUCTIONS; i++) auction_free(&auctions[i]);
    return 0;
}
