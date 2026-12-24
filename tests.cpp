#include "book.hpp"
#include <iostream>
#include <random>
#include <vector>
#include <cstdlib>
using namespace tg;
#define CHECK(x) do{if(!(x)){std::cerr<<"Failed at line "<<__LINE__<<": "<<#x<<'\n';std::exit(1);}}while(false)
using enum Side;
using enum Policy;
void cases(){
    Book<100,130,8> b;
    std::array<Fill,8> trades{};
    unsigned count=0;
    auto send=[&](Order o){return b.submit(o,[&](Fill f) noexcept {trades.at(count++)=f;});};
    CHECK(send({1,buy,99,5}).status==Status::rejected);
    CHECK(send({1,buy,230,5}).status==Status::rejected);
    CHECK(send({1,sell,100,0}).status==Status::rejected);
    CHECK(send({0,buy,100,5}).status==Status::rejected);
    CHECK(send({9,buy,100,5}).status==Status::rejected);
    CHECK(send({1,buy,100,5,market}).status==Status::rejected);
    CHECK(send({1,buy,0,5,market}).remaining==5);
    send({1,sell,229,20}); send({2,sell,100,10});send({3,sell,100,40});
    CHECK(send({1,buy,229,2}).status==Status::rejected);
    CHECK(b.reduce(2,5) && !b.reduce(2,6) && !b.reduce(2,0));
    CHECK(send({4,buy,228,46,fok}).status==Status::cancelled);
    CHECK(count==0 && b.top(sell).qty==45);
    CHECK(send({4,buy,229,46,fok}).status==Status::filled);
    CHECK(count==3 && trades[0].maker==2 && trades[1].maker==3 && trades[2].price==229);
    CHECK(b.remaining(1)==19 && b.cancel(1) && !b.cancel(1));
    send({1,buy,100,10});send({2,buy,164,10});send({3,buy,164,10});send({4,buy,164,10});
    CHECK(b.cancel(3) && b.cancel(4) && b.top(buy).qty==10);
    CHECK(send({5,sell,0,21,market}).remaining==1);
    CHECK(trades[3].maker==2 && trades[4].maker==1 && !b.top(buy).qty);
    send({1,sell,100,UINT32_MAX});send({2,sell,100,UINT32_MAX});
    CHECK(b.top(sell).qty==2ULL*UINT32_MAX);
}

// Independent, deliberately simple oracle: scan every resting order in arrival order.
void compare(){
    Book<100,130,64> b;
    std::vector<Order> pool;
    std::mt19937 gen(2027);
    for(int step=0;step<50000;++step){
        Id id=1u+gen()%64u;
        auto it=std::find_if(pool.begin(),pool.end(),[&](auto& a){return a.id==id;});
        Qty qty=1u+gen()%50u;
        auto op=gen()%10u;
        if(op==0){
            CHECK(b.cancel(id)==(it!=pool.end()));
            if(it!=pool.end()) pool.erase(it);
        } else if(op==1){
            bool ok=it!=pool.end() && qty<it->qty;
            CHECK(b.reduce(id,qty)==ok);
            if(ok) it->qty=qty;
        } else {
            auto policy=op<7?rest:op==7?market:op==8?ioc:fok;
            Side s=gen()%2?buy:sell;
            Order o{id,s,policy==market?0:100+static_cast<Price>(gen()%130),qty,policy};
            std::vector<Fill> expected,actual;
            Status status=Status::rejected;
            if(it==pool.end()){
                auto copy=pool;
                while(qty){
                    auto best=copy.end();
                    for(auto j=copy.begin();j!=copy.end();++j){
                        if(j->side==s) continue;
                        if(policy!=market && (s==buy?j->price>o.price:j->price<o.price)) continue;
                        if(best==copy.end() || (s==buy?j->price<best->price:j->price>best->price)) best=j;
                    }
                    if(best==copy.end()) break;
                    Qty n=std::min(qty,best->qty);
                    expected.push_back({best->id,id,best->price,n});
                    qty-=n;best->qty-=n;
                    if(!best->qty) copy.erase(best);
                }
                if(policy==fok && qty){qty=o.qty;expected.clear();}
                else pool=copy;
                status=!qty?Status::filled:policy==rest?Status::resting:Status::cancelled;
                if(status==Status::resting){auto residual=o;residual.qty=qty;pool.push_back(residual);}
            }

            actual.reserve(64);
            auto result=b.submit(o,[&](Fill f) noexcept {actual.push_back(f);});
            CHECK(actual==expected && result.status==status && result.remaining==qty);
        }
        for(auto s:{buy,sell}){
            Quote q{};
            for(auto a:pool) if(a.side==s){
                if(!q.qty || (s==buy?a.price>q.price:a.price<q.price)) q={a.price,a.qty};
                else if(a.price==q.price) q.qty+=a.qty;
            }
            CHECK(q==b.top(s));
        }
        std::array<Qty,65> sizes{};
        for(auto a:pool) sizes[a.id]=a.qty;
        for(Id i=1;i<=64;++i) CHECK(b.remaining(i)==sizes[i]);
    }
}
int main(){cases();compare();std::cout<<"Boundary checks and 50,000 reference comparisons passed.\n";}
