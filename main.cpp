#include "book.hpp"
#include <iostream>
#include <sstream>
#include <fstream>
#include <string>
#include <stdexcept>

using namespace tg;
static Book<> book;
static constexpr const char* names[]={"filled","resting","cancelled","rejected"};
void process(std::istream& input) {
    std::string line;
    unsigned seq=0;
    while(std::getline(input,line)) {
        ++seq;
        if(line.empty() || line[0]=='#') continue;
        std::istringstream in(line);
        std::string op,side,policy,extra;
        long long id=0,qty=0;
        Price price=0;
        auto invalid=[&] { throw std::runtime_error("Invalid command on line "+std::to_string(seq)); };
        if(!(in>>op>>id) || id<1 || id>4096) invalid();
        auto slot=static_cast<Id>(id);
        auto size=[&] {
            if(qty<1 || qty>4294967295LL) invalid();
            return static_cast<Qty>(qty);
        };
        if(op=="cancel") {
            if(in>>extra) invalid();
            std::cout<<seq<<" cancel "<<id<<(book.cancel(slot)?" ok":" rejected")<<'\n';
        } else if(op=="reduce") {
            if(!(in>>qty) || in>>extra) invalid();
            std::cout<<seq<<" reduce "<<id<<(book.reduce(slot,size())?" ok":" rejected")<<'\n';
        } else {
            if(op!="order" || !(in>>side>>price>>qty>>policy) || in>>extra) invalid();
            if(side!="buy" && side!="sell") invalid();
            Policy mode=Policy::rest;
            if(policy=="ioc") mode=Policy::ioc;
            else if(policy=="market") mode=Policy::market;
            else if(policy=="fok") mode=Policy::fok;
            else if(policy!="limit") invalid();
            auto result=book.submit({slot,side=="buy"?Side::buy:Side::sell,price,size(),mode},
                [](Fill f) noexcept {
                    std::cout<<"  fill maker="<<f.maker<<" taker="<<f.taker<<" qty="<<f.qty<<" price_paise="<<f.price<<'\n';
                });
            std::cout<<seq<<" order "<<id<<" "<<names[static_cast<unsigned>(result.status)]<<" remaining="<<result.remaining<<'\n';
        }
        auto b=book.top(Side::buy),a=book.top(Side::sell);
        std::cout<<"  bid "<<b.qty<<" @ "<<b.price<<" | ask "<<a.qty<<" @ "<<a.price<<'\n';
    }
}
int main(int argc,char** argv) {
    try {
        if(argc==2 && std::string(argv[1])=="-") process(std::cin);
        else {
            std::ifstream input(argc==2?argv[1]:"orders.txt");
            if(!input) throw std::runtime_error("Cannot open order file");
            process(input);
        }
    } catch(const std::exception& e) { std::cerr<<e.what()<<'\n';return 1; }
}
