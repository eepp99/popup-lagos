// ─────────────────────────────────────────────────────────────
//  Pop Up — Lagos setup + sample events
//  Sample events are made up (venues are generic, not real businesses).
//  They sit in real Lagos areas. If someone picks a place outside Lagos,
//  the same pattern is moved over to that place so the map is never empty.
//  Real events come from people posting in the app.
//
//  startsIn → hours from now (negative = already started)
//  hours    → how long it runs
// ─────────────────────────────────────────────────────────────

const HOME_CITY = { name: "Lagos", sub: "Nigeria", lat: 6.4550, lng: 3.4100 };

// Quick picks on the location page
const AREAS = [
  { name: "Victoria Island", sub: "Lagos, Nigeria", lat: 6.4281, lng: 3.4219 },
  { name: "Lekki Phase 1",   sub: "Lagos, Nigeria", lat: 6.4478, lng: 3.4723 },
  { name: "Ikoyi",           sub: "Lagos, Nigeria", lat: 6.4549, lng: 3.4350 },
  { name: "Yaba",            sub: "Lagos, Nigeria", lat: 6.5095, lng: 3.3711 },
  { name: "Surulere",        sub: "Lagos, Nigeria", lat: 6.5010, lng: 3.3580 },
  { name: "Ikeja",           sub: "Lagos, Nigeria", lat: 6.5960, lng: 3.3420 },
  { name: "Lagos Island",    sub: "Lagos, Nigeria", lat: 6.4541, lng: 3.3947 },
  { name: "Ajah",            sub: "Lagos, Nigeria", lat: 6.4670, lng: 3.5700 },
];

// Other cities on the location page
const CITIES = [
  { name: "Abuja", sub: "Nigeria", lat: 9.0579, lng: 7.4951, city: true },
  { name: "Port Harcourt", sub: "Nigeria", lat: 4.8156, lng: 7.0498, city: true },
  { name: "Ibadan", sub: "Nigeria", lat: 7.3775, lng: 3.9470, city: true },
  { name: "Abeokuta", sub: "Nigeria", lat: 7.1475, lng: 3.3619, city: true },
  { name: "Enugu", sub: "Nigeria", lat: 6.4584, lng: 7.5464, city: true },
  { name: "Benin City", sub: "Nigeria", lat: 6.3350, lng: 5.6037, city: true },
  { name: "Owerri", sub: "Nigeria", lat: 5.4850, lng: 7.0350, city: true },
  { name: "Ilorin", sub: "Nigeria", lat: 8.4966, lng: 4.5421, city: true },
  { name: "Akure", sub: "Nigeria", lat: 7.2571, lng: 5.2058, city: true },
  { name: "Asaba", sub: "Nigeria", lat: 6.1985, lng: 6.7310, city: true },
  { name: "Calabar", sub: "Nigeria", lat: 4.9757, lng: 8.3417, city: true },
  { name: "Uyo", sub: "Nigeria", lat: 5.0377, lng: 7.9128, city: true },
  { name: "Warri", sub: "Nigeria", lat: 5.5544, lng: 5.7932, city: true },
  { name: "Kano", sub: "Nigeria", lat: 12.0022, lng: 8.5920, city: true },
];

const CATEGORIES = {
  party:    "Parties",
  music:    "Afrobeats & Live",
  dayparty: "Day parties",
  food:     "Food & Brunch",
  beach:    "Beach",
  comedy:   "Comedy",
  art:      "Art & Culture",
  markets:  "Markets & Pop-ups",
  active:   "Fitness",
  film:     "Film",
};

const img = (id) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=70`;

const SAMPLE_EVENTS = [
  {
    id: "s-vi-rooftop", title: "Sunset Rooftop Sessions", category: "music",
    venue: "Rooftop bar, Victoria Island", lat: 6.4300, lng: 3.4180,
    startsIn: -1, hours: 4, price: "₦10,000", going: 214, host: "Tolu",
    image: img("photo-1470229722913-7c0e2dbbafd3"),
    description: "Afrobeats and amapiano DJs on a rooftop as the sun goes down over the lagoon. Dress to impress.",
    links: { tickets: "https://example.com/tickets/rooftop", instagram: "https://instagram.com/" },
  },
  {
    id: "s-lekki-market", title: "Lekki Night Market", category: "markets",
    venue: "Open-air lot, Lekki Phase 1", lat: 6.4470, lng: 3.4700,
    startsIn: -2, hours: 5, price: "Free entry", going: 532, host: "Kemi",
    image: img("photo-1555939594-58d7cb561ad1"),
    description: "Suya, small chops, small brands and a live band. Bring cash and your appetite.",
    links: { instagram: "https://instagram.com/" },
  },
  {
    id: "s-owambe", title: "Owambe Saturday", category: "party",
    venue: "Event hall, Ikeja GRA", lat: 6.5810, lng: 3.3560,
    startsIn: 3, hours: 6, price: "₦15,000", going: 389, host: "Bisi",
    image: img("photo-1492684223066-81342ee5ff30"),
    description: "Full owambe energy: live band, jollof, aso-ebi encouraged, spraying definitely allowed.",
    links: { tickets: "https://example.com/tickets/owambe", instagram: "https://instagram.com/" },
  },
  {
    id: "s-yaba-comedy", title: "Yaba Laughs Open Mic", category: "comedy",
    venue: "Hub space, Yaba", lat: 6.5095, lng: 3.3760,
    startsIn: 2, hours: 2, price: "₦3,000", going: 87, host: "Seun",
    image: img("photo-1516280440614-37939bbacd81"),
    description: "New comedians, old jokes, cold drinks. Sign up at the door if you're brave.",
    links: { tickets: "https://example.com/tickets/laughs", instagram: "https://instagram.com/" },
  },
  {
    id: "s-ikoyi-art", title: "Late Gallery Opening", category: "art",
    venue: "Gallery, Ikoyi", lat: 6.4560, lng: 3.4380,
    startsIn: 20, hours: 3, price: "Free", going: 61, host: "Adaeze",
    image: img("photo-1554907984-15263bfd63bd"),
    description: "Opening night for a new group show by young Lagos artists. Meet the artists, free drinks while they last.",
    links: { website: "https://example.com", instagram: "https://instagram.com/" },
  },
  {
    id: "s-run", title: "Saturday Run Club", category: "active",
    venue: "Waterfront, Ikoyi", lat: 6.4470, lng: 3.4290,
    startsIn: 15, hours: 1.5, price: "Free", going: 143, host: "Femi",
    image: img("photo-1552674605-db6ffd4facb5"),
    description: "Easy 5K before the heat kicks in. All paces welcome, zobo for everyone who finishes.",
    links: { instagram: "https://instagram.com/" },
  },
  {
    id: "s-jazz", title: "Jazz & Palmwine Night", category: "music",
    venue: "Lounge, Lagos Island", lat: 6.4520, lng: 3.3960,
    startsIn: -0.5, hours: 3, price: "₦8,000", going: 98, host: "Dayo",
    image: img("photo-1415201364774-f6f0bb35f28f"),
    description: "A six-piece band, candlelight and a highlife set to close the night.",
    links: { tickets: "https://example.com/tickets/jazz" },
  },
  {
    id: "s-vinyl", title: "Vinyl & Thrift Swap", category: "markets",
    venue: "Courtyard, Surulere", lat: 6.5000, lng: 3.3590,
    startsIn: 22, hours: 5, price: "Free", going: 76, host: "Ife",
    image: img("photo-1483412033650-1015ddeb83d1"),
    description: "Fela, King Sunny Ade and old-school R&B on vinyl, plus thrift fashion. Bring something to swap.",
    links: { instagram: "https://instagram.com/" },
  },
  {
    id: "s-beach", title: "Beach Day Party", category: "beach",
    venue: "Beach, Oniru", lat: 6.4225, lng: 3.4480,
    startsIn: 1, hours: 6, price: "₦7,500", going: 1024, host: "Ebuka",
    image: img("photo-1514525253161-7a46d19cd819"),
    description: "Sand, speakers and a sunset you won't forget. Cabanas available, wristbands at the gate.",
    links: { tickets: "https://example.com/tickets/beach", instagram: "https://instagram.com/", tiktok: "https://tiktok.com/" },
  },
  {
    id: "s-brunch", title: "Bottomless Brunch", category: "food",
    venue: "Restaurant, Victoria Island", lat: 6.4310, lng: 3.4260,
    startsIn: -1.5, hours: 4, price: "₦25,000", going: 156, host: "Chioma",
    image: img("photo-1504674900247-0877df9cc836"),
    description: "Unlimited mimosas, a DJ from 1pm and long tables. Come solo and leave with new friends.",
    links: { tickets: "https://example.com/tickets/brunch", instagram: "https://instagram.com/" },
  },
  {
    id: "s-cinema", title: "Open-air Nollywood Night", category: "film",
    venue: "Garden, Lekki", lat: 6.4400, lng: 3.4900,
    startsIn: 5, hours: 3, price: "₦5,000", going: 410, host: "Nneka",
    image: img("photo-1489599849927-2ee91cede3ba"),
    description: "A Nollywood classic on a giant screen, popcorn, chapman and bean bags.",
    links: { tickets: "https://example.com/tickets/cinema" },
  },
  {
    id: "s-dayparty", title: "Amapiano Day Party", category: "dayparty",
    venue: "Garden lounge, Lekki Phase 1", lat: 6.4440, lng: 3.4620,
    startsIn: 0.5, hours: 6, price: "₦10,000", going: 287, host: "Zainab",
    image: img("photo-1533174072545-7a4b6ad7a6c3"),
    description: "Pool, grills and back-to-back amapiano from 2pm till late.",
    links: { tickets: "https://example.com/tickets/dayparty", instagram: "https://instagram.com/" },
  },
];

// Sample events are made up, so they have no ticket page of their own. Their buttons open
// real, working Lagos pages instead: Eventbrite listings in the same category, plus the
// matching Instagram and TikTok hashtags.
(() => {
  const EB = { music: "music--events/", party: "nightlife--events/", dayparty: "nightlife--events/", food: "food-and-drink--events/",
    comedy: "comedy/", art: "arts--events/", active: "health--events/", film: "film-and-media--events/" };
  const TAG = { music: "lagosnightlife", party: "lagosparty", dayparty: "lagosdayparty", food: "lagosfood", beach: "lagosbeach",
    comedy: "lagoscomedy", art: "lagosart", markets: "lagosmarket", active: "lagosfitness", film: "lagoscinema" };
  SAMPLE_EVENTS.forEach((e) => {
    const was = e.links || {}, tag = TAG[e.category] || "lagosevents";
    e.links = { tickets: "https://www.eventbrite.com/d/nigeria--lagos/" + (EB[e.category] || "events/") };
    if (was.website) e.links.website = "https://tix.africa/discover";
    if (was.instagram) e.links.instagram = "https://www.instagram.com/explore/tags/" + tag + "/";
    if (was.tiktok) e.links.tiktok = "https://www.tiktok.com/tag/" + tag;
  });
})();
