// Çiz Bil kelime havuzu: çizmesi kolay, herkesin bildiği kelimeler
export const WORDS: string[] = `
elma armut muz çilek karpuz kiraz üzüm limon portakal ananas havuç domates biber patlıcan mısır mantar
pizza hamburger dondurma pasta kurabiye simit çay kahve ekmek peynir yumurta balık tavuk sandviç patates lolipop
kedi köpek tavşan aslan zürafa fil maymun penguen balina köpekbalığı kaplumbağa yılan kurbağa kelebek arı örümcek
baykuş tavuk inek at domuz koyun ördek kuş fare ayı kirpi deve timsah ahtapot denizyıldızı salyangoz yunus
güneş ay yıldız bulut yağmur şimşek kar gökkuşağı yanardağ dağ ağaç çiçek gül kaktüs yaprak orman ada deniz dalga
ev kale çadır köprü kule fener okul hastane cami deniz feneri piramit gökdelen
araba otobüs bisiklet motosiklet uçak helikopter gemi tekne tren roket denizaltı traktör itfaiye ambulans kaykay balon
telefon bilgisayar televizyon saat gözlük şemsiye anahtar kilit makas kalem kitap mum ampul pil kamera gitar piyano davul
mikrofon kulaklık sandalye masa yatak kanepe lamba ayna kapı pencere merdiven küvet tuvalet buzdolabı fırın tava
çatal kaşık bıçak bardak fincan şişe tabak kova süpürge diş fırçası tarak havlu yastık
şapka gömlek pantolon elbise ayakkabı çorap eldiven atkı kravat çanta cüzdan yüzük kolye taç
top futbol basketbol tenis yüzme kayak bowling satranç zar uçurtma salıncak kaydırak
göz burun kulak ağız el ayak kalp diş beyin iskelet
kalp öpücük sarılmak hediye çiçek buketi pasta mumu düğün yüzüğü aşk mektubu balayı sinema patlamış mısır
hayalet vampir robot uzaylı ejderha deniz kızı korsan prenses kral sihirbaz büyücü kardan adam noel baba
doktor polis aşçı itfaiyeci astronot ressam
bayrak harita pusula hazine çapa çekiç testere tornavida mıknatıs
`
  .split(/\s{2,}|\n/)
  .flatMap((line) => line.trim().split(' '))
  .filter(Boolean);

// Bazı kelimeler iki kelimeden oluşuyor; listede tek kelime olarak bölünmesin diye ayrıca ekliyoruz
export const PHRASES: string[] = ['deniz feneri', 'diş fırçası', 'kardan adam', 'noel baba', 'deniz kızı', 'patlamış mısır', 'aşk mektubu', 'düğün yüzüğü', 'çiçek buketi', 'pasta mumu'];

const phraseParts = new Set(PHRASES.flatMap((p) => p.split(' ')));
const SAFE_SINGLE = new Set(['deniz', 'çiçek', 'pasta', 'diş', 'mısır', 'kral', 'top', 'kalp']);

export const WORD_POOL: string[] = [
  ...new Set([...WORDS.filter((w) => !phraseParts.has(w) || SAFE_SINGLE.has(w)), ...PHRASES]),
];
