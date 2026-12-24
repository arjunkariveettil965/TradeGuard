#include "book.hpp"
#include <chrono>
#include <string>
#include <iostream>
#include <vector>
#include <random>
#include <stdexcept>
using namespace tg;
using Clock=std::chrono::steady_clock;
using namespace std::chrono;
static Book<> book;
int main(){
    constexpr int batches=8192;
    std::vector<Order> stream;
    std::mt19937 rand(42);
    for(int cycle=0;cycle<batches;++cycle){
        auto side=cycle%2?Side::buy:Side::sell;
        for(Id i=1;i<=64;++i)
            stream.push_back({i,side,38000+static_cast<Price>(rand()%4096),10});
        for(Id i=65;i<=96;++i)
            stream.push_back({i,cycle%2?Side::sell:Side::buy,0,20,Policy::market});
    }
    std::vector<long long> times(stream.size());
    std::uint64_t digest=0, fills=0;
    auto send=[&](Order o){
        auto r=book.submit(o,[&](Fill f) noexcept {
            digest=digest*31+static_cast<std::uint64_t>(f.price)+f.maker;
            ++fills;
        });
        if(r.status==Status::rejected || r.status==Status::cancelled) throw std::runtime_error("unexpected status");
    };
    for(auto o:stream) send(o);
    auto reference=digest;
    auto validate=[&]{
        if(digest!=reference || fills!=64ULL*batches || book.top(Side::buy).qty || book.top(Side::sell).qty)
            throw std::runtime_error("replay mismatch");
    };
    for(int pass=1;pass<=3;++pass){
        digest=fills=0;
        constexpr int repeats=32;
        auto start=Clock::now();
        for(int iteration=0;iteration<repeats;++iteration){
            digest=fills=0;
            for(auto o:stream) send(o);
            validate();
        }
        auto elapsed=duration<double>(Clock::now()-start).count();
        validate();
        std::cout<<"Pass "<<pass<<": "<<static_cast<long long>(static_cast<double>(stream.size())*repeats/elapsed)<<" orders/s\n";
    }
    digest=fills=0;
    for(std::size_t i=0;i<stream.size();++i){
        auto start=Clock::now();
        send(stream[i]);
        times[i]=duration_cast<nanoseconds>(Clock::now()-start).count();
    }
    validate();
    std::sort(times.begin(),times.end());
    std::cout<<stream.size()<<" orders, "<<fills<<" fills per replay (32 replays per throughput pass). Checksum "<<digest<<"\n";
    std::cout<<"Per order including clock overhead (ns): p50 "<<(times[times.size()/2]==0?"below clock resolution":std::to_string(times[times.size()/2]))
             <<" p99 "<<times[times.size()*99/100]<<" p99.9 "<<times[times.size()*999/1000]<<"\n";
}
