// Places by train from home, a kept list (his pick 21 Dec 19:52, option C). New York only for now. Each time is the
// fastest scheduled trip Claude found in the operator's own printed timetable, read through a summarising reader on
// 21 Dec 2026 (Amtrak's Empire Service timetable printed that day; its Acela and Northeast Regional timetables from
// stored copies of 24 and 22 Oct 2026). A summarised timetable is a lead (D-317), so the page says "about" and names
// the source; "also" marks a second, independent read that agreed (Omio's listings, read through search the same day).
// Montauk: the LIRR's Montauk Branch timetable (effective 9 Nov 2026 to 28 Feb 2027), one direct train, read 21 Dec.
// Metro-North (Beacon, Cold Spring) couldn't be read reliably (its tables don't keep their columns): not listed, a gap.
window.RAIL_FROM = {
  "new york": { checked: "2026-12-21", operator: "Amtrak", places: [
    { city: "Philadelphia", region: "PA", minutes: 69, train: "Acela 2207", page: "https://content.amtrak.com/content/timetable/Acela.pdf", also: "Omio: Acela 1 h 10" },
    { city: "Poughkeepsie", region: "NY", minutes: 85, train: "Empire Service 233", page: "https://content.amtrak.com/content/timetable/Empire%20Service.pdf" },
    { city: "Rhinebeck", region: "NY", station: "Rhinecliff", minutes: 97, train: "Empire Service 237", page: "https://content.amtrak.com/content/timetable/Empire%20Service.pdf" },
    { city: "New Haven", region: "CT", minutes: 105, train: "Northeast Regional 86", page: "https://content.amtrak.com/content/timetable/Northeast%20Regional.pdf" },
    { city: "Hudson", region: "NY", minutes: 118, train: "Empire Service 237", page: "https://content.amtrak.com/content/timetable/Empire%20Service.pdf", also: "Omio: Empire Service 1 h 56" },
    { city: "Baltimore", region: "MD", minutes: 141, train: "Northeast Regional 161", page: "https://content.amtrak.com/content/timetable/Northeast%20Regional.pdf" },
    { city: "Albany", region: "NY", station: "Albany-Rensselaer", minutes: 145, train: "Empire Service 237", page: "https://content.amtrak.com/content/timetable/Empire%20Service.pdf" },
    { city: "Mystic", region: "CT", minutes: 167, train: "Northeast Regional 1164", page: "https://content.amtrak.com/content/timetable/Northeast%20Regional.pdf" },
    { city: "Washington", region: "DC", minutes: 175, train: "Acela 2271", page: "https://content.amtrak.com/content/timetable/Acela.pdf" },
    { city: "Providence", region: "RI", minutes: 181, train: "Acela 2250", page: "https://content.amtrak.com/content/timetable/Acela.pdf" },
    { city: "Boston", region: "MA", minutes: 238, train: "Acela 2256", page: "https://content.amtrak.com/content/timetable/Acela.pdf" },
    { city: "Montauk", region: "NY", minutes: 197, train: "LIRR train 2 (12:40 am, direct)", operator: "Long Island Rail Road", page: "https://www.mta.info/document/85016" }] } };
