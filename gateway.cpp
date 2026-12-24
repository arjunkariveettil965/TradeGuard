#include "book.hpp"
#include <iostream>
#include <sstream>
#include <string>
using namespace tg;

// Private line protocol. Only the local sequencer owns stdin.
static Book<> book;
static std::array<Fill,4096> tape;
int main(){
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    std::string line;
    while(std::getline(std::cin,line)){
        std::istringstream input(line);
        char op=' ',side=' ';
        unsigned policy=0;
        Order o{};
        if(!(input>>op>>o.id>>side>>o.price>>o.qty>>policy)) return 2;
        o.side=side=='B'?Side::buy:Side::sell;
        o.policy=static_cast<Policy>(policy);
        Result r{Status::rejected,0};
        unsigned n=0;
        if(op=='C' && book.cancel(o.id)) r={Status::cancelled,0};
        if(op=='R' && book.reduce(o.id,o.qty)) r={Status::resting,o.qty};
        if(op=='N') r=book.submit(o, [&](Fill f) noexcept {tape[n++]=f;});
        const auto b=book.top(Side::buy),a=book.top(Side::sell);
        std::cout<<"["<<static_cast<int>(r.status)<<","<<r.remaining<<","<<b.price<<","<<b.qty<<","<<a.price<<","<<a.qty<<",[";
        for(unsigned i=0;i<n;++i){
            auto f=tape[i];
            if(i) std::cout<<",";
            std::cout<<"["<<f.maker<<","<<f.price<<","<<f.qty<<"]";
        }
        std::cout<<"]]\n"<<std::flush;
    }
}
