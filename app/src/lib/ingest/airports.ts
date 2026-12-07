// Airport + airline reference data used to read itineraries from any airline or travel site.
// code: [city, airport name keywords, UTC offset hours]

export const AIRPORTS: Record<string, [string, string, number]> = {
  // India
  DEL: ['Delhi', 'Indira Gandhi', 5.5], BOM: ['Mumbai', 'Chhatrapati Shivaji', 5.5], BLR: ['Bengaluru', 'Kempegowda', 5.5],
  MAA: ['Chennai', 'Chennai', 5.5], CCU: ['Kolkata', 'Netaji Subhash', 5.5], HYD: ['Hyderabad', 'Rajiv Gandhi', 5.5],
  COK: ['Kochi', 'Cochin', 5.5], AMD: ['Ahmedabad', 'Sardar Vallabhbhai', 5.5], PNQ: ['Pune', 'Pune', 5.5],
  GOI: ['Goa', 'Dabolim', 5.5], GOX: ['Goa', 'Manohar', 5.5], TRV: ['Thiruvananthapuram', 'Trivandrum', 5.5],
  JAI: ['Jaipur', 'Jaipur', 5.5], LKO: ['Lucknow', 'Chaudhary Charan Singh', 5.5], IXC: ['Chandigarh', 'Chandigarh', 5.5],
  ATQ: ['Amritsar', 'Sri Guru Ram Dass', 5.5], GAU: ['Guwahati', 'Lokpriya Gopinath', 5.5], BBI: ['Bhubaneswar', 'Biju Patnaik', 5.5],
  NAG: ['Nagpur', 'Babasaheb Ambedkar', 5.5], IDR: ['Indore', 'Devi Ahilyabai', 5.5], VNS: ['Varanasi', 'Lal Bahadur Shastri', 5.5],
  PAT: ['Patna', 'Jay Prakash Narayan', 5.5], IXB: ['Bagdogra', 'Bagdogra', 5.5], SXR: ['Srinagar', 'Sheikh ul-Alam', 5.5],
  CCJ: ['Kozhikode', 'Calicut', 5.5], IXE: ['Mangaluru', 'Mangalore', 5.5], VTZ: ['Visakhapatnam', 'Visakhapatnam', 5.5],
  IXR: ['Ranchi', 'Birsa Munda', 5.5], RPR: ['Raipur', 'Swami Vivekananda', 5.5], BDQ: ['Vadodara', 'Vadodara', 5.5],
  STV: ['Surat', 'Surat', 5.5], IXZ: ['Port Blair', 'Veer Savarkar', 5.5], DED: ['Dehradun', 'Jolly Grant', 5.5],
  // Gulf / Middle East
  DXB: ['Dubai', 'Dubai International', 4], DWC: ['Dubai', 'Al Maktoum', 4], AUH: ['Abu Dhabi', 'Zayed International', 4],
  SHJ: ['Sharjah', 'Sharjah', 4], RKT: ['Ras Al Khaimah', 'Ras Al Khaimah', 4], DOH: ['Doha', 'Hamad', 3],
  MCT: ['Muscat', 'Muscat', 4], BAH: ['Bahrain', 'Bahrain', 3], KWI: ['Kuwait', 'Kuwait', 3],
  RUH: ['Riyadh', 'King Khalid', 3], JED: ['Jeddah', 'King Abdulaziz', 3], DMM: ['Dammam', 'King Fahd', 3], MED: ['Medina', 'Prince Mohammad', 3],
  // Asia
  SIN: ['Singapore', 'Changi', 8], KUL: ['Kuala Lumpur', 'Kuala Lumpur', 8], BKK: ['Bangkok', 'Suvarnabhumi', 7], DMK: ['Bangkok', 'Don Mueang', 7],
  HKT: ['Phuket', 'Phuket', 7], HKG: ['Hong Kong', 'Hong Kong', 8], CMB: ['Colombo', 'Bandaranaike', 5.5], KTM: ['Kathmandu', 'Tribhuvan', 5.75],
  DAC: ['Dhaka', 'Hazrat Shahjalal', 6], MLE: ['Malé', 'Velana', 5], DPS: ['Bali', 'Ngurah Rai', 8], NRT: ['Tokyo', 'Narita', 9], HND: ['Tokyo', 'Haneda', 9],
  ICN: ['Seoul', 'Incheon', 9], PEK: ['Beijing', 'Capital', 8], PVG: ['Shanghai', 'Pudong', 8], SGN: ['Ho Chi Minh City', 'Tan Son Nhat', 7], HAN: ['Hanoi', 'Noi Bai', 7],
  // Europe
  LHR: ['London', 'Heathrow', 0], LGW: ['London', 'Gatwick', 0], MAN: ['Manchester', 'Manchester', 0], CDG: ['Paris', 'Charles de Gaulle', 1],
  FRA: ['Frankfurt', 'Frankfurt', 1], MUC: ['Munich', 'Munich', 1], AMS: ['Amsterdam', 'Schiphol', 1], ZRH: ['Zurich', 'Zurich', 1],
  IST: ['Istanbul', 'Istanbul Airport', 3], FCO: ['Rome', 'Fiumicino', 1], MAD: ['Madrid', 'Barajas', 1], BCN: ['Barcelona', 'El Prat', 1], VIE: ['Vienna', 'Vienna', 1],
  // Americas / Oceania / Africa
  JFK: ['New York', 'John F. Kennedy', -5], EWR: ['Newark', 'Newark', -5], SFO: ['San Francisco', 'San Francisco', -8], LAX: ['Los Angeles', 'Los Angeles', -8],
  ORD: ['Chicago', "O'Hare", -6], IAD: ['Washington', 'Dulles', -5], SEA: ['Seattle', 'Seattle', -8], YYZ: ['Toronto', 'Pearson', -5], YVR: ['Vancouver', 'Vancouver', -8],
  SYD: ['Sydney', 'Kingsford Smith', 11], MEL: ['Melbourne', 'Tullamarine', 11], JNB: ['Johannesburg', 'O. R. Tambo', 2], NBO: ['Nairobi', 'Jomo Kenyatta', 3], CAI: ['Cairo', 'Cairo', 2]
};

export const AIRLINES: Record<string, string> = {
  '6E': 'IndiGo', AI: 'Air India', IX: 'Air India Express', UK: 'Vistara', SG: 'SpiceJet', QP: 'Akasa Air', I5: 'AIX Connect', G8: 'Go First',
  EK: 'Emirates', EY: 'Etihad Airways', FZ: 'flydubai', G9: 'Air Arabia', QR: 'Qatar Airways', WY: 'Oman Air', GF: 'Gulf Air', KU: 'Kuwait Airways',
  SV: 'Saudia', XY: 'flynas', J9: 'Jazeera Airways', SQ: 'Singapore Airlines', TR: 'Scoot', MH: 'Malaysia Airlines', AK: 'AirAsia', TG: 'Thai Airways',
  CX: 'Cathay Pacific', UL: 'SriLankan Airlines', BG: 'Biman', LH: 'Lufthansa', BA: 'British Airways', AF: 'Air France', KL: 'KLM', LX: 'Swiss',
  '3L': 'Air Arabia Abu Dhabi', E5: 'Air Arabia Egypt', '3O': 'Air Arabia Maroc', J2: 'Azerbaijan Airlines', PC: 'Pegasus', OV: 'SalamAir',
  RJ: 'Royal Jordanian', ME: 'Middle East Airlines', MS: 'EgyptAir', PK: 'PIA', '9W': 'Jet Airways', S5: 'Star Air', '2T': 'Fly91', OD: 'Batik Air', FD: 'Thai AirAsia',
  VJ: 'VietJet', OZ: 'Asiana', KE: 'Korean Air', JL: 'Japan Airlines', NH: 'ANA', CA: 'Air China', MU: 'China Eastern', CZ: 'China Southern', W6: 'Wizz Air', FR: 'Ryanair', U2: 'easyJet',
  TK: 'Turkish Airlines', VS: 'Virgin Atlantic', UA: 'United', AA: 'American Airlines', DL: 'Delta', AC: 'Air Canada', QF: 'Qantas', ET: 'Ethiopian'
};

/** Find an airport code from free text (an IATA code or an airport/city name). */
export function airportFrom(s: string): string | undefined {
  const code = s.match(/\b([A-Z]{3})\b/g)?.find(c => AIRPORTS[c]);
  if (code) return code;
  const low = s.toLowerCase();
  let best: string | undefined, bestLen = 0;
  for (const [c, [city, name]] of Object.entries(AIRPORTS)) {
    for (const k of [name, city]) if (k.length > bestLen && low.includes(k.toLowerCase())) { best = c; bestLen = k.length; }
  }
  return best;
}

export const cityOf = (code?: string) => (code && AIRPORTS[code]?.[0]) || code || '';
export const tzOf = (code?: string) => (code ? AIRPORTS[code]?.[2] : undefined);

// Country of each airport, for domestic vs international timing (reach 2 h vs 3 h before).
const COUNTRY_GROUPS: Record<string, string> = {
  IN: 'DEL BOM BLR MAA CCU HYD COK AMD PNQ GOI GOX TRV JAI LKO IXC ATQ GAU BBI NAG IDR VNS PAT IXB SXR CCJ IXE VTZ IXR RPR BDQ STV IXZ DED',
  AE: 'DXB DWC AUH SHJ RKT', SA: 'RUH JED DMM MED', TH: 'BKK DMK HKT', JP: 'NRT HND', CN: 'PEK PVG', VN: 'SGN HAN',
  GB: 'LHR LGW MAN', DE: 'FRA MUC', US: 'JFK EWR SFO LAX ORD IAD SEA', CA: 'YYZ YVR', AU: 'SYD MEL', ES: 'MAD BCN'
};
const COUNTRY: Record<string, string> = Object.fromEntries(Object.entries(COUNTRY_GROUPS).flatMap(([c, codes]) => codes.split(' ').map(a => [a, c])));
/** Both airports in the same country (unknown airports count as international — the safer, earlier reminder). */
export const isDomestic = (from?: string, to?: string) => !!(from && to && COUNTRY[from] && COUNTRY[from] === COUNTRY[to]);
