#pragma once
#include <array>
#include <algorithm>
#include <bit>
#include <cstdint>
#include <limits>

namespace tg {
using Price = std::int64_t; // paise
using Qty = std::uint32_t;
using Id = std::uint32_t;
enum class Side { buy, sell };
enum class Policy { rest, ioc, fok, market };
enum class Status { filled, resting, cancelled, rejected };
struct Order {
    Id id;
    Side side;
    Price price;
    Qty qty;
    Policy policy = Policy::rest;
};
struct Fill {
    Id maker, taker;
    Price price;
    Qty qty;
    bool operator==(const Fill&) const = default;
};
struct Result {
    Status status;
    Qty remaining;
};
struct Quote {
    Price price{};
    std::uint64_t qty{};
    bool operator==(const Quote&) const = default;
};

// Single writer. Zero denotes no order. The caller supplies active slot IDs.
// Each occupied price has one FIFO chain. Two bitmaps find the best price.
template<Price Low = 38000, std::size_t Ticks = 4096, std::size_t Slots = 4096>
class Book {
    static_assert(Low > 0 && Ticks > 0 && Ticks <= 4096 && Slots > 0 && Slots <= 65535);
    static_assert(Low <= std::numeric_limits<Price>::max() - 4096);
    struct Node { Order order{}; Id prev{}, next{}; };
    struct Level { Id first{}, last{}; std::uint64_t qty{}; };
    // Each group covers 64 prices. A set group bit guarantees a nonempty
    // word, so best() may use a second bit scan without walking empty ticks.
    struct Ladder {
        std::array<Level,Ticks> levels{};
        std::array<std::uint64_t,(Ticks+63)/64> bits{};
        std::uint64_t groups{};
        static unsigned extreme(std::uint64_t x, Side side) noexcept {
            return static_cast<unsigned>(side == Side::buy ? 63-std::countl_zero(x) : std::countr_zero(x));
        }
        std::size_t best(Side side) const noexcept {
            auto g = extreme(groups,side);
            return 64u*g + extreme(bits[g],side);
        }
        void mark(std::size_t i, bool on) noexcept {
            auto g=i/64;
            auto bit=1ULL<<(i%64);
            if (on) bits[g]|=bit;
            else bits[g]&=~bit;
            if (bits[g]) groups|=1ULL<<g;
            else groups&=~(1ULL<<g);
        }
    };
    std::array<Node,Slots+1> nodes{};
    Ladder bids{}, asks{};
    Ladder& ladder(Side s) { return s==Side::buy ? bids : asks; }
    static std::size_t index(Price p) { return static_cast<std::size_t>(p-Low); }
    static bool crosses(const Order& o, Price p) {
        return o.policy==Policy::market || (o.side==Side::buy ? p<=o.price : p>=o.price);
    }
    // Append behind every earlier order at this price. Partial execution
    // leaves a maker in its original position until the last share trades.
    void append(Order o) {
        auto& l=ladder(o.side);
        auto i=index(o.price);
        auto& q=l.levels[i];
        nodes[o.id]={o,q.last,0};
        if (q.last) nodes[q.last].next=o.id;
        else { q.first=o.id; l.mark(i,true); }
        q.last=o.id;
        q.qty+=o.qty;
    }
    void unlink(Id id) {
        auto& n=nodes[id];
        auto& l=ladder(n.order.side);
        auto i=index(n.order.price);
        auto& q=l.levels[i];
        q.qty-=n.order.qty;
        if(n.prev) nodes[n.prev].next=n.next;
        else q.first=n.next;
        if(n.next) nodes[n.next].prev=n.prev;
        else q.last=n.prev;
        if(!q.first) l.mark(i,false);
        n={};
    }
    // FOK needs an atomic decision. Sum eligible volume without mutating
    // queues first. The single writer guarantees liquidity cannot change.
    static bool enough(const Order& o, const Ladder& l, Side other) {
        if (!l.groups) return false;
        std::uint64_t have=0;
        auto i=l.best(other);
        while (crosses(o,Low+static_cast<Price>(i))) {
            have+=l.levels[i].qty;
            if(have>=o.qty) return true;
            if(other==Side::sell) { if(++i==Ticks) break; }
            else { if(!i) break; --i; }
        }
        return false;
    }
public:
    Quote top(Side s) const {
        const auto& l=s==Side::buy ? bids : asks;
        if(!l.groups) return {};
        auto i=l.best(s);
        return {Low+static_cast<Price>(i),l.levels[i].qty};
    }
    Qty remaining(Id id) const { return id<=Slots ? nodes[id].order.qty : 0; }
    bool cancel(Id id) {
        if(!remaining(id)) return false;
        unlink(id);
        return true;
    }
    // Reducing size at the same price preserves time priority.
    bool reduce(Id id, Qty qty) {
        if(!qty || qty>=remaining(id)) return false;
        auto& o=nodes[id].order;
        ladder(o.side).levels[index(o.price)].qty-=o.qty-qty;
        o.qty=qty;
        return true;
    }
    // The sink must not re-enter the book. Market orders always cancel residuals.
    template<class Sink>
    Result submit(Order o, Sink&& emit) {
        static_assert(noexcept(emit(Fill{})));
        if(!o.id || o.id>Slots || remaining(o.id) || !o.qty ||
           (o.side!=Side::buy && o.side!=Side::sell) ||
           (o.policy!=Policy::market && o.policy!=Policy::rest &&
            o.policy!=Policy::ioc && o.policy!=Policy::fok) ||
           (o.policy==Policy::market ? o.price!=0 : (o.price<Low || index(o.price)>=Ticks)))
            return {Status::rejected,o.qty};
        Side other=o.side==Side::buy ? Side::sell : Side::buy;
        auto& l=ladder(other);
        if(o.policy==Policy::fok && !enough(o,l,other)) return {Status::cancelled,o.qty};
        while(o.qty && l.groups) {
            auto& q=l.levels[l.best(other)];
            auto& maker=nodes[q.first].order;
            if(!crosses(o,maker.price)) break;
            Qty size=std::min(o.qty,maker.qty);
            Fill trade{maker.id,o.id,maker.price,size};
            o.qty-=size;
            maker.qty-=size;
            q.qty-=size;
            // unlink removes any remaining quantity. Here it is already
            // zero, so the level is debited exactly once for this fill.
            if(!maker.qty) unlink(trade.maker);
            emit(Fill{trade});
        }
        if(!o.qty) return {Status::filled,0};
        if(o.policy!=Policy::rest) return {Status::cancelled,o.qty};
        append(o);
        return {Status::resting,o.qty};
    }
};
}
