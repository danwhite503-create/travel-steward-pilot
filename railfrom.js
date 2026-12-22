// Places by train from home, a kept list (his pick 21 Dec 19:52, option C). New York only for now. Each time is the
// fastest scheduled trip Claude found in the operator's own printed timetable, read through a summarising reader on
// 21 Dec 2026 (Amtrak's Empire Service timetable printed that day; its Acela and Northeast Regional timetables from
// stored copies of 24 and 22 Oct 2026). A summarised timetable is a lead (D-317), so the page says "about" and names
// the source; "also" marks a second, independent read that agreed (Omio's listings, read through search the same day).
// Montauk: the LIRR's Montauk Branch timetable (effective 9 Nov 2026 to 28 Feb 2027), one direct train, read 21 Dec.
// "at" is the arrival station, searched on Apple's map so the pin sits where the train stops (his recording
// 21 Dec 21:01: clarity and accuracy); the city is the fallback.
// Metro-North (Beacon, Cold Spring) couldn't be read reliably (its tables don't keep their columns): not listed, a gap.
window.RAIL_FROM = {
  "new york": { checked: "2026-12-21", operator: "Amtrak", places: [
    { city: "Philadelphia", at: "30th Street Station, Philadelphia", region: "PA", minutes: 69, train: "Acela 2207", page: "https://content.amtrak.com/content/timetable/Acela.pdf", also: "Omio: Acela 1 h 10" },
    { city: "Poughkeepsie", at: "Poughkeepsie Station, Poughkeepsie", region: "NY", minutes: 85, train: "Empire Service 233", page: "https://content.amtrak.com/content/timetable/Empire%20Service.pdf" },
    { city: "Rhinebeck", at: "Rhinecliff Station, Rhinecliff", region: "NY", station: "Rhinecliff", minutes: 97, train: "Empire Service 237", page: "https://content.amtrak.com/content/timetable/Empire%20Service.pdf" },
    { city: "New Haven", at: "Union Station, New Haven", region: "CT", minutes: 105, train: "Northeast Regional 86", page: "https://content.amtrak.com/content/timetable/Northeast%20Regional.pdf" },
    { city: "Hudson", at: "Hudson Station, Hudson", region: "NY", minutes: 118, train: "Empire Service 237", page: "https://content.amtrak.com/content/timetable/Empire%20Service.pdf", also: "Omio: Empire Service 1 h 56" },
    { city: "Baltimore", at: "Penn Station, Baltimore", region: "MD", minutes: 141, train: "Northeast Regional 161", page: "https://content.amtrak.com/content/timetable/Northeast%20Regional.pdf" },
    { city: "Albany", at: "Albany-Rensselaer Station, Rensselaer", region: "NY", station: "Albany-Rensselaer", minutes: 145, train: "Empire Service 237", page: "https://content.amtrak.com/content/timetable/Empire%20Service.pdf" },
    { city: "Mystic", at: "Mystic Station, Mystic", region: "CT", minutes: 167, train: "Northeast Regional 1164", page: "https://content.amtrak.com/content/timetable/Northeast%20Regional.pdf" },
    { city: "Washington", at: "Union Station, Washington", region: "DC", minutes: 175, train: "Acela 2271", page: "https://content.amtrak.com/content/timetable/Acela.pdf" },
    { city: "Providence", at: "Providence Station, Providence", region: "RI", minutes: 181, train: "Acela 2250", page: "https://content.amtrak.com/content/timetable/Acela.pdf" },
    { city: "Boston", at: "South Station, Boston", region: "MA", minutes: 238, train: "Acela 2256", page: "https://content.amtrak.com/content/timetable/Acela.pdf" },
    { city: "Montauk", at: "Montauk Station, Montauk", region: "NY", minutes: 197, train: "LIRR train 2 (12:40 am, direct)", operator: "Long Island Rail Road", page: "https://www.mta.info/document/85016" }] } };
