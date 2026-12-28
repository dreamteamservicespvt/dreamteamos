/**
 * ── Tenglish: Telugu as the team reads and types it, in English letters (2026-12-23) ──
 *
 * Nidhi speaks Telugu, and what she says (and what she heard) comes back from the voice service in Telugu script. The people who keep the
 * book speak Telugu and read it only in English letters, so every caption goes through here first:
 *
 *   "మూడు వందల యాభై రూపాయలు క్యాష్‌లో పెట్టాను, సేవ్ చేయనా?"  →  "₹350 cash lo pettanu, save cheyana?"
 *
 * Three steps, word by word: a number said in words becomes figures (an amount is read by its figures, not by its letters); an English word
 * written in Telugu letters becomes the English word; everything else is spelled the way the team spells it on WhatsApp (త "th", ద "d",
 * చ్చ "ch", a long first vowel doubled: "maata", "moodu"). It is a caption, not a transliteration standard: it has to read at a glance.
 *
 * Pure. Text without a Telugu letter comes back as it is.
 */

const TELUGU = /[\u{0C00}-\u{0C7F}]/u;
export const hasTelugu = (text: string): boolean => TELUGU.test(text);

// ── Letters ──────────────────────────────────────────────────────────────────────────────────────

const CONSONANT: Record<string, string> = {
  క: "k", ఖ: "kh", గ: "g", ఘ: "gh", ఙ: "n", చ: "ch", ఛ: "ch", జ: "j", ఝ: "jh", ఞ: "n", ట: "t", ఠ: "th", డ: "d", ఢ: "dh", ణ: "n",
  త: "th", థ: "th", ద: "d", ధ: "dh", న: "n", ప: "p", ఫ: "f", బ: "b", భ: "bh", మ: "m", య: "y", ర: "r", ఱ: "r", ల: "l", ళ: "l", ఴ: "l",
  వ: "v", శ: "s", ష: "sh", స: "s", హ: "h", ౘ: "ch", ౙ: "j", ౚ: "r",
};
const VOWEL: Record<string, string> = { అ: "a", ఆ: "A", ఇ: "i", ఈ: "I", ఉ: "u", ఊ: "U", ఋ: "ru", ౠ: "ru", ఎ: "e", ఏ: "e", ఐ: "ai", ఒ: "o", ఓ: "o", ఔ: "au" };
const SIGN: Record<string, string> = { "ా": "A", "ి": "i", "ీ": "I", "ు": "u", "ూ": "U", "ృ": "ri", "ౄ": "ri", "ె": "e", "ే": "e", "ై": "ai", "ొ": "o", "ో": "o", "ౌ": "au", "ౖ": "ai" };
const VIRAMA = "్", ANUSVARA = "ం";

/** Two consonants together, as they are typed: only the ones that are not simply one after the other. */
const PAIR: Record<string, string> = {
  "th+th": "th", "ch+ch": "ch", "d+dh": "ddh", "k+sh": "ksh", "j+n": "gn", "n+k": "nk", "th+v": "thv", "t+th": "tth",
};

/** One Telugu word in English letters. */
function spell(word: string): string {
  // The sounds of the word: consonants without their vowel, and the vowels (a capital for a long one).
  const sounds: { c?: string; v?: string }[] = [];
  const letters = [...word];
  for (let i = 0; i < letters.length; i++) {
    const ch = letters[i];
    if (CONSONANT[ch]) {
      sounds.push({ c: CONSONANT[ch] });
      const next = letters[i + 1];
      if (next === VIRAMA) i++;
      else if (next && SIGN[next]) { sounds.push({ v: SIGN[next] }); i++; } else sounds.push({ v: "a" });
    } else if (VOWEL[ch]) sounds.push({ v: VOWEL[ch] });
    else if (SIGN[ch]) sounds.push({ v: SIGN[ch] });
    else if (ch === ANUSVARA) {
      const next = letters[i + 1] ? CONSONANT[letters[i + 1]] : undefined;
      // Before a lip sound, a soft one or nothing it is an "m": samvathsaram, konchem. Everywhere else an "n": entha, vandalu.
      sounds.push({ c: !next || /^(p|b|bh|m|f|v|y|r|l|s|sh|h)$/.test(next) ? "m" : "n" });
    } else if (ch === "ః") sounds.push({ c: "h" });
    else if (!/[\u{0C00}-\u{0C7F}]/u.test(ch)) sounds.push({ c: ch });
  }
  let out = "", vowels = 0;
  for (let i = 0; i < sounds.length; i++) {
    const { c, v } = sounds[i];
    if (c !== undefined) {
      const next = sounds[i + 1]?.c;
      const pair = next !== undefined ? PAIR[`${c}+${next}`] : undefined;
      if (pair !== undefined) { out += pair; i++; continue; }
      out += c;
      continue;
    }
    // A long vowel is written twice where the ear needs it: in the first syllable (maata, moodu, meeru). Further on once is enough (matladu).
    const first = vowels++ === 0;
    out += v === "A" ? (first ? "aa" : "a") : v === "I" ? (first ? "ee" : "i") : v === "U" ? (first ? "oo" : "u") : v;
  }
  return out;
}

// ── English words written in Telugu letters ──────────────────────────────────────────────────────

/** English word → how Telugu script writes it. A final "్" also stands for the form with "ు" (బ్యాంక్, బ్యాంకు). */
const ENGLISH: Record<string, string> = {
  // money
  cash: "క్యాష్ కాష్", bank: "బ్యాంక్ బాంక్", account: "అకౌంట్ ఎకౌంట్ అకౌంటు ఖాతా", accounts: "అకౌంట్స్ అకౌంట్లు", balance: "బ్యాలెన్స్ బాలెన్స్ బ్యాలన్స్", amount: "అమౌంట్ ఎమౌంట్", amounts: "అమౌంట్స్",
  payment: "పేమెంట్", payments: "పేమెంట్స్", transfer: "ట్రాన్స్‌ఫర్ ట్రాన్స్ఫర్ ట్రాన్స్ఫరు", transaction: "ట్రాన్సాక్షన్ ట్రాన్జాక్షన్", transactions: "ట్రాన్సాక్షన్స్",
  UPI: "యూపీఐ యుపిఐ యూపిఐ", PhonePe: "ఫోన్‌పే ఫోన్పే ఫోన్‌పె", GPay: "జీపే జిపే", "Google Pay": "గూగుల్‌పే", Paytm: "పేటీఎం పేటియం", card: "కార్డ్", cheque: "చెక్ చెక్కు", ATM: "ఏటీఎం",
  income: "ఇన్‌కమ్ ఇన్కమ్ ఇన్‌కం ఇన్కం", expense: "ఎక్స్‌పెన్స్ ఎక్స్పెన్స్", expenses: "ఎక్స్‌పెన్సెస్ ఎక్స్పెన్సెస్", profit: "ప్రాఫిట్", loss: "లాస్", budget: "బడ్జెట్ బడ్జెట్టు", total: "టోటల్", bill: "బిల్ బిల్లు", bills: "బిల్స్ బిల్లులు", bonus: "బోనస్",
  rent: "రెంట్", salary: "శాలరీ సాలరీ సేలరీ", salaries: "శాలరీస్ సాలరీస్ శాలరీలు సాలరీలు", incentive: "ఇన్సెంటివ్", incentives: "ఇన్సెంటివ్స్", sale: "సేల్", sales: "సేల్స్", client: "క్లయింట్ క్లైంట్", clients: "క్లయింట్స్ క్లైంట్స్", customer: "కస్టమర్", customers: "కస్టమర్స్",
  tax: "ట్యాక్స్ టాక్స్", GST: "జీఎస్టీ జిఎస్టి", fee: "ఫీ", fees: "ఫీస్ ఫీజు", loan: "లోన్", advance: "అడ్వాన్స్", refund: "రీఫండ్ రిఫండ్", interest: "ఇంట్రెస్ట్", commission: "కమిషన్", discount: "డిస్కౌంట్", percent: "పర్సెంట్ పర్సంట్", rupees: "రుపీస్", income_tax: "",
  // what it was for
  petrol: "పెట్రోల్", diesel: "డీజిల్", auto: "ఆటో", bus: "బస్ బస్సు", train: "ట్రైన్", taxi: "టాక్సీ ట్యాక్సీ", cab: "క్యాబ్", travel: "ట్రావెల్", ticket: "టికెట్ టిక్కెట్ టికెట్టు", tickets: "టికెట్స్", parking: "పార్కింగ్", bike: "బైక్", car: "కార్",
  tea: "టీ", coffee: "కాఫీ", snacks: "స్నాక్స్", food: "ఫుడ్", lunch: "లంచ్", dinner: "డిన్నర్", breakfast: "బ్రేక్‌ఫాస్ట్ బ్రేక్ఫాస్ట్", tiffin: "టిఫిన్", biryani: "బిర్యానీ", water: "వాటర్", party: "పార్టీ", hotel: "హోటల్", restaurant: "రెస్టారెంట్",
  current: "కరెంట్", internet: "ఇంటర్నెట్", "wi-fi": "వైఫై", phone: "ఫోన్", mobile: "మొబైల్", recharge: "రీఛార్జ్ రీచార్జ్ రిఛార్జ్", software: "సాఫ్ట్‌వేర్ సాఫ్ట్వేర్", tool: "టూల్", tools: "టూల్స్", subscription: "సబ్‌స్క్రిప్షన్ సబ్స్క్రిప్షన్",
  ad: "యాడ్", ads: "యాడ్స్ అడ్స్", marketing: "మార్కెటింగ్", Facebook: "ఫేస్‌బుక్ ఫేస్బుక్", Instagram: "ఇన్‌స్టాగ్రామ్ ఇన్స్టాగ్రామ్", Google: "గూగుల్", YouTube: "యూట్యూబ్", WhatsApp: "వాట్సాప్ వాట్సప్", video: "వీడియో", videos: "వీడియోస్ వీడియోలు", poster: "పోస్టర్", posters: "పోస్టర్స్", website: "వెబ్‌సైట్ వెబ్సైట్", social: "సోషల్", media: "మీడియా",
  office: "ఆఫీస్ ఆఫీసు", supplies: "సప్లైస్", stationery: "స్టేషనరీ", printer: "ప్రింటర్", print: "ప్రింట్", paper: "పేపర్", chair: "చైర్", chairs: "చైర్స్", table: "టేబుల్", laptop: "ల్యాప్‌టాప్ ల్యాప్టాప్ లాప్టాప్", computer: "కంప్యూటర్", camera: "కెమెరా", keyboard: "కీబోర్డ్", mouse: "మౌస్", light: "లైట్", lights: "లైట్స్", fan: "ఫ్యాన్", AC: "ఏసీ", equipment: "ఎక్విప్‌మెంట్ ఎక్విప్మెంట్", furniture: "ఫర్నిచర్",
  repair: "రిపేర్", repairs: "రిపేర్స్", maintenance: "మెయింటెనెన్స్ మెయింటనెన్స్", service: "సర్వీస్", services: "సర్వీసెస్", cleaning: "క్లీనింగ్", courier: "కొరియర్", medical: "మెడికల్", hospital: "హాస్పిటల్", gift: "గిఫ్ట్", shop: "షాప్ షాపు", store: "స్టోర్", market: "మార్కెట్ మార్కెట్టు", electricity: "ఎలక్ట్రిసిటీ", refreshments: "రిఫ్రెష్‌మెంట్స్ రిఫ్రెష్మెంట్స్",
  miscellaneous: "మిసిలేనియస్ మిస్సిలేనియస్", infrastructure: "ఇన్‌ఫ్రాస్ట్రక్చర్ ఇన్ఫ్రాస్ట్రక్చర్", other: "అదర్", others: "అదర్స్",
  // the app and the talk
  save: "సేవ్", add: "యాడ్‌ చేసి", entry: "ఎంట్రీ", entries: "ఎంట్రీస్ ఎంట్రీలు", delete: "డిలీట్", cancel: "క్యాన్సిల్ కాన్సిల్ క్యాన్సల్", edit: "ఎడిట్", change: "చేంజ్ ఛేంజ్", update: "అప్‌డేట్ అప్డేట్", undo: "అన్‌డూ అన్డూ", check: "చెక్‌ చేసి", list: "లిస్ట్", screen: "స్క్రీన్", app: "యాప్", button: "బటన్", photo: "ఫోటో", photos: "ఫోటోస్", picture: "పిక్చర్", image: "ఇమేజ్", screenshot: "స్క్రీన్‌షాట్ స్క్రీన్షాట్", voice: "వాయిస్", record: "రికార్డ్", recording: "రికార్డింగ్", mic: "మైక్", message: "మెసేజ్", notification: "నోటిఫికేషన్", reminder: "రిమైండర్", report: "రిపోర్ట్", details: "డీటెయిల్స్ డిటైల్స్ డీటైల్స్", number: "నంబర్ నెంబర్", numbers: "నంబర్స్", category: "కేటగిరీ క్యాటగిరీ కేటగిరి", categories: "కేటగిరీస్", draft: "డ్రాఫ్ట్", confirm: "కన్ఫర్మ్ కన్‌ఫర్మ్", clear: "క్లియర్", correct: "కరెక్ట్", ready: "రెడీ", start: "స్టార్ట్", stop: "స్టాప్", problem: "ప్రాబ్లమ్ ప్రాబ్లం", idea: "ఐడియా", question: "క్వశ్చన్", answer: "ఆన్సర్", doubt: "డౌట్", line: "లైన్", online: "ఆన్‌లైన్ ఆన్లైన్", offline: "ఆఫ్‌లైన్ ఆఫ్లైన్", net: "నెట్", network: "నెట్‌వర్క్ నెట్వర్క్",
  today: "టుడే", month: "మంత్", week: "వీక్", day: "డే", date: "డేట్", time: "టైమ్ టైం", year: "ఇయర్", last: "లాస్ట్", first: "ఫస్ట్", next: "నెక్స్ట్", daily: "డైలీ", weekly: "వీక్లీ", monthly: "మంత్లీ", yesterday: "ఎస్టర్డే", Sunday: "సండే", Monday: "మండే", Tuesday: "ట్యూస్డే", Wednesday: "వెడ్నెస్డే", Thursday: "థర్స్డే", Friday: "ఫ్రైడే", Saturday: "సాటర్డే",
  January: "జనవరి", February: "ఫిబ్రవరి", March: "మార్చ్", April: "ఏప్రిల్", May: "మే", June: "జూన్", July: "జులై జూలై", August: "ఆగస్ట్ ఆగస్టు", September: "సెప్టెంబర్", October: "అక్టోబర్", November: "నవంబర్", December: "డిసెంబర్",
  OK: "ఓకే ఒకే", okay: "ఓకేయ్", yes: "ఎస్ యెస్", no: "నో", super: "సూపర్", great: "గ్రేట్", good: "గుడ్", morning: "మార్నింగ్", evening: "ఈవినింగ్", night: "నైట్", hi: "హాయ్", hello: "హలో", hey: "హే", thanks: "థ్యాంక్స్ థాంక్స్", "thank you": "థాంక్యూ థ్యాంక్యూ", please: "ప్లీజ్", sorry: "సారీ", sir: "సార్ సర్", madam: "మేడమ్ మేడం", wow: "వావ్", bye: "బై", tension: "టెన్షన్", busy: "బిజీ", team: "టీమ్ టీం", leader: "లీడర్", manager: "మేనేజర్", company: "కంపెనీ", business: "బిజినెస్", work: "వర్క్", project: "ప్రాజెక్ట్", order: "ఆర్డర్", orders: "ఆర్డర్స్", staff: "స్టాఫ్", member: "మెంబర్", members: "మెంబర్స్", meeting: "మీటింగ్", plan: "ప్లాన్", target: "టార్గెట్",
  // more of the same, 2026-12-23: what is not here is written by its sound ("dipajit", and a file read "fail")
  note: "నోట్", rate: "రేట్", price: "ప్రైస్", deposit: "డిపాజిట్", withdraw: "విత్‌డ్రా", withdrawal: "విత్‌డ్రాయల్ విత్‌డ్రావల్", credit: "క్రెడిట్", debit: "డెబిట్", statement: "స్టేట్‌మెంట్", EMI: "ఈఎంఐ ఇఎంఐ", insurance: "ఇన్సూరెన్స్ ఇన్స్యూరెన్స్", receipt: "రిసీట్ రిసీప్ట్ రిసిప్ట్", invoice: "ఇన్వాయిస్ ఇన్‌వాయిస్", package: "ప్యాకేజ్ ప్యాకేజీ", charge: "ఛార్జ్ చార్జ్", charges: "ఛార్జెస్ చార్జెస్ ఛార్జీలు చార్జీలు", penalty: "పెనాల్టీ", fine: "ఫైన్", installment: "ఇన్‌స్టాల్‌మెంట్", banking: "బ్యాంకింగ్", "net banking": "నెట్‌బ్యాంకింగ్", locker: "లాకర్", silver: "సిల్వర్", revenue: "రెవెన్యూ", turnover: "టర్నోవర్", margin: "మార్జిన్", cost: "కాస్ట్", saving: "సేవింగ్", investment: "ఇన్వెస్ట్‌మెంట్", stock: "స్టాక్", fund: "ఫండ్", offer: "ఆఫర్", cashback: "క్యాష్‌బ్యాక్", wallet: "వాలెట్", contract: "కాంట్రాక్ట్",
  doctor: "డాక్టర్", driver: "డ్రైవర్", editor: "ఎడిటర్", designer: "డిజైనర్", model: "మోడల్", artist: "ఆర్టిస్ట్", anchor: "యాంకర్", actor: "యాక్టర్", freelancer: "ఫ్రీలాన్సర్", auditor: "ఆడిటర్", accountant: "అకౌంటెంట్", lawyer: "లాయర్", partner: "పార్ట్‌నర్", owner: "ఓనర్", vendor: "వెండర్", dealer: "డీలర్", supplier: "సప్లయర్ సప్లైయర్", agent: "ఏజెంట్", agency: "ఏజెన్సీ", friend: "ఫ్రెండ్", brother: "బ్రదర్", sister: "సిస్టర్", family: "ఫ్యామిలీ", electrician: "ఎలక్ట్రీషియన్", plumber: "ప్లంబర్", watchman: "వాచ్‌మెన్ వాచ్‌మ్యాన్", security: "సెక్యూరిటీ", photographer: "ఫోటోగ్రాఫర్", cameraman: "కెమెరామెన్ కెమెరామ్యాన్", admin: "అడ్మిన్", employee: "ఎంప్లాయీ ఎంప్లాయి",
  gas: "గ్యాస్", box: "బాక్స్", charger: "ఛార్జర్ చార్జర్", charging: "ఛార్జింగ్ చార్జింగ్", battery: "బ్యాటరీ", cable: "కేబుల్", monitor: "మానిటర్", headphones: "హెడ్‌ఫోన్స్", speaker: "స్పీకర్", tripod: "ట్రైపాడ్", "hard disk": "హార్డ్‌డిస్క్", paint: "పెయింట్", painting: "పెయింటింగ్", bag: "బ్యాగ్", watch: "వాచ్", glass: "గ్లాస్", plate: "ప్లేట్", bottle: "బాటిల్", juice: "జ్యూస్", "ice cream": "ఐస్‌క్రీమ్", ice: "ఐస్", sweet: "స్వీట్", fruit: "ఫ్రూట్", vegetables: "వెజిటబుల్స్", chicken: "చికెన్", mutton: "మటన్", egg: "ఎగ్", rice: "రైస్", meals: "మీల్స్", "cool drink": "కూల్‌డ్రింక్", "cool drinks": "కూల్‌డ్రింక్స్", parcel: "పార్సెల్ పార్సిల్", cake: "కేక్", cover: "కవర్", file: "ఫైల్", pen: "పెన్", book: "బుక్", notebook: "నోట్‌బుక్", xerox: "జిరాక్స్", scan: "స్కాన్", flex: "ఫ్లెక్స్", banner: "బ్యానర్", sticker: "స్టిక్కర్", design: "డిజైన్", animation: "యానిమేషన్ అనిమేషన్", "voice-over": "వాయిస్‌ఓవర్", music: "మ్యూజిక్", song: "సాంగ్", story: "స్టోరీ", page: "పేజ్ పేజీ", profile: "ప్రొఫైల్", campaign: "క్యాంపెయిన్", lead: "లీడ్", promotion: "ప్రమోషన్", dress: "డ్రెస్", shirt: "షర్ట్", shoes: "షూస్", costume: "కాస్ట్యూమ్", makeup: "మేకప్", studio: "స్టూడియో",
  flight: "ఫ్లైట్", traffic: "ట్రాఫిక్", tyre: "టైర్", oil: "ఆయిల్", servicing: "సర్వీసింగ్", wash: "వాష్", laundry: "లాండ్రీ", movie: "మూవీ", cinema: "సినిమా", game: "గేమ్", house: "హౌస్", home: "హోమ్", hostel: "హాస్టల్", flat: "ఫ్లాట్", school: "స్కూల్", college: "కాలేజ్ కాలేజీ", function: "ఫంక్షన్", birthday: "బర్త్‌డే", decoration: "డెకరేషన్", donation: "డొనేషన్", prize: "ప్రైజ్", flower: "ఫ్లవర్", bouquet: "బొకే", invitation: "ఇన్విటేషన్", medicine: "మెడిసిన్", delivery: "డెలివరీ", shopping: "షాపింగ్", grocery: "గ్రోసరీ గ్రాసరీ", groceries: "గ్రోసరీస్ గ్రాసరీస్", booking: "బుకింగ్", location: "లొకేషన్ లోకేషన్", salon: "సెలూన్", server: "సర్వర్", system: "సిస్టమ్ సిస్టం",
  form: "ఫారమ్ ఫారం ఫార్మ్ ఫామ్", minute: "మినిట్", second: "సెకండ్", half: "హాఫ్", double: "డబుల్", single: "సింగిల్", wrong: "రాంగ్", right: "రైట్", perfect: "పర్ఫెక్ట్ పర్‌ఫెక్ట్", nice: "నైస్", welcome: "వెల్‌కమ్", congrats: "కంగ్రాట్స్", congratulations: "కంగ్రాచులేషన్స్ కంగ్రాట్యులేషన్స్", just: "జస్ట్", only: "ఓన్లీ", already: "ఆల్రెడీ", really: "రియల్లీ రియలీ", real: "రియల్", sure: "షూర్ ష్యూర్", better: "బెటర్", happy: "హ్యాపీ", on: "ఆన్", off: "ఆఫ్", login: "లాగిన్", password: "పాస్‌వర్డ్", repeat: "రిపీట్", explain: "ఎక్స్‌ప్లెయిన్", exact: "ఎగ్జాక్ట్", exactly: "ఎగ్జాక్ట్లీ", error: "ఎర్రర్", issue: "ఇష్యూ", slow: "స్లో", example: "ఎగ్జాంపుల్", history: "హిస్టరీ", situation: "సిట్యుయేషన్ సిచ్యుయేషన్", summary: "సమ్మరీ", graph: "గ్రాఫ్", chart: "చార్ట్", point: "పాయింట్", maximum: "మ్యాక్సిమమ్ మ్యాక్సిమం", minimum: "మినిమమ్ మినిమం", highest: "హైయెస్ట్", lowest: "లోయెస్ట్", over: "ఓవర్", under: "అండర్", down: "డౌన్", weekend: "వీకెండ్", holiday: "హాలిడే", festival: "ఫెస్టివల్", feel: "ఫీల్", confusion: "కన్ఫ్యూజన్", confuse: "కన్ఫ్యూజ్", information: "ఇన్ఫర్మేషన్", suggestion: "సజెషన్", advice: "అడ్వైస్", difference: "డిఫరెన్స్", percentage: "పర్సెంటేజ్", increase: "ఇంక్రీజ్", decrease: "డిక్రీజ్", reduce: "రెడ్యూస్", reason: "రీజన్", purpose: "పర్పస్", name: "నేమ్", data: "డేటా", sound: "సౌండ్", signal: "సిగ్నల్", connection: "కనెక్షన్", connect: "కనెక్ట్", touch: "టచ్", click: "క్లిక్", press: "ప్రెస్", tap: "ట్యాప్", search: "సెర్చ్", show: "షో", remove: "రిమూవ్", replace: "రీప్లేస్", skip: "స్కిప్", wait: "వెయిట్", relax: "రిలాక్స్", enjoy: "ఎంజాయ్", health: "హెల్త్", life: "లైఫ్", smart: "స్మార్ట్", important: "ఇంపార్టెంట్", urgent: "అర్జెంట్", special: "స్పెషల్", regular: "రెగ్యులర్", separate: "సెపరేట్", common: "కామన్", automatic: "ఆటోమేటిక్", possible: "పాసిబుల్", available: "అవైలబుల్", complete: "కంప్లీట్", late: "లేట్", previous: "ప్రీవియస్",
  // what she is asked to do, 2026-12-28: "డ్యాన్స్ చేయి" was read "dyaans cheyi", and she did not dance
  dance: "డాన్స్ డ్యాన్స్ డాన్సు డ్యాన్సు", dancing: "డాన్సింగ్ డ్యాన్సింగ్", step: "స్టెప్", steps: "స్టెప్స్ స్టెప్పులు", walk: "వాక్", walking: "వాకింగ్", catwalk: "క్యాట్‌వాక్ క్యాట్వాక్", magic: "మ్యాజిక్ మాజిక్", cricket: "క్రికెట్", batting: "బ్యాటింగ్", bowling: "బౌలింగ్", sixer: "సిక్సర్", badminton: "బ్యాడ్మింటన్", shuttle: "షటిల్",
  temple: "టెంపుల్", cat: "క్యాట్", tiger: "టైగర్", lion: "లయన్", rabbit: "ర్యాబిట్", elephant: "ఎలిఫెంట్", peacock: "పీకాక్", lipstick: "లిప్‌స్టిక్ లిప్స్టిక్", popcorn: "పాప్‌కార్న్ పాప్కార్న్", cream: "క్రీమ్ క్రీం", spicy: "స్పైసీ", rocket: "రాకెట్", robot: "రోబోట్ రోబో", selfie: "సెల్ఫీ", "high five": "హైఫైవ్", five: "ఫైవ్", "hi-fi": "హైఫై",
  "shake hand": "షేక్‌హ్యాండ్ షేక్హ్యాండ్", shake: "షేక్", hand: "హ్యాండ్", hands: "హ్యాండ్స్", love: "లవ్", "love you": "లవ్యూ లవ్‌యూ", you: "యూ", kite: "కైట్", gym: "జిమ్", exercise: "ఎక్సర్‌సైజ్ ఎక్సర్సైజ్", hug: "హగ్", kiss: "కిస్", jump: "జంప్", clap: "క్లాప్", claps: "క్లాప్స్", fun: "ఫన్", funny: "ఫన్నీ", action: "యాక్షన్", smile: "స్మైల్", hurry: "హర్రీ",
  // how a talk is ended: `nidhiStop` has to know it
  shut: "షట్", "shut down": "షట్‌డౌన్ షట్డౌన్", switch: "స్విచ్", silent: "సైలెంట్", mute: "మ్యూట్", cut: "కట్", exit: "ఎగ్జిట్", quit: "క్విట్", disconnect: "డిస్‌కనెక్ట్ డిస్కనెక్ట్",
  Srinu: "శ్రీను శ్రీనూ", Govardhan: "గోవర్ధన్ గోవర్థన్",
  personal: "పర్సనల్", normal: "నార్మల్", extra: "ఎక్స్‌ట్రా ఎక్స్ట్రా", average: "యావరేజ్", compare: "కంపేర్", control: "కంట్రోల్", safe: "సేఫ్", full: "ఫుల్", free: "ఫ్రీ", simple: "సింపుల్", easy: "ఈజీ", quick: "క్విక్", same: "సేమ్", usual: "యూజువల్", spend: "స్పెండ్", spending: "స్పెండింగ్", type: "టైప్", select: "సెలెక్ట్", option: "ఆప్షన్", open: "ఓపెన్", close: "క్లోజ్", send: "సెండ్", share: "షేర్", call: "కాల్", part: "పార్ట్", set: "సెట్", pending: "పెండింగ్", done: "డన్", missing: "మిస్సింగ్", miss: "మిస్", match: "మ్యాచ్", DTS: "డీటీఎస్ డిటిఎస్", Nova: "నోవా", Nidhi: "నిధి", Swiggy: "స్విగ్గీ", Zomato: "జొమాటో", Uber: "ఊబర్ ఉబర్", Rapido: "రాపిడో", Ola: "ఓలా", Jio: "జియో", Airtel: "ఎయిర్‌టెల్ ఎయిర్టెల్", Amazon: "అమెజాన్", Flipkart: "ఫ్లిప్‌కార్ట్ ఫ్లిప్కార్ట్", ChatGPT: "చాట్‌జీపీటీ", AI: "ఏఐ",
};

/** Telugu words that would be taken for an English one, and the names and courtesies people always spell one way. */
const AS_TYPED: Record<string, string> = {
  సరే: "sare", సరేనా: "sarena", సరేలే: "sarele", సరి: "sari", గారు: "garu", గారూ: "garu", గారి: "gari", గారికి: "gariki", నమస్తే: "namaste", నమస్కారం: "namaskaram", ఆ: "aa", ఈ: "ee", ఏ: "ye", ఓ: "o",
  శ్రీ: "Sri", మేలు: "melu", లోనే: "lone", లోనూ: "lonu", బాగా: "baga", చాలా: "chala", చాలు: "chalu", కదా: "kada", ఇంకా: "inka", అంతా: "antha", మనీ: "money", పే: "pay", ఫోన్పే: "PhonePe",
};

/** What a Telugu keyboard leaves inside a word to keep two letters apart. */
const JOINERS = /[\u{200B}-\u{200D}\u{2060}\u{FEFF}]/u;
const bare = (word: string): string => word.replace(new RegExp(JOINERS.source, "gu"), "");

const plural = (english: string): string => (/s$/i.test(english) ? english : /[^aeiou]y$/.test(english) ? `${english.slice(0, -1)}ies` : `${english}${/(x|z|ch|sh)$/.test(english) ? "es" : "s"}`);

const LOANS: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [english, spellings] of Object.entries(ENGLISH)) {
    for (const raw of spellings.split(" ")) {
      const te = bare(raw);
      // Two of the spellings above carry the verb after them, to say which "యాడ్" is meant; alone it is the advertisement.
      if (!te || te === "చేసి" || (english === "add" && te === "యాడ్") || (english === "check" && te === "చెక్")) continue;
      map.set(te, english);
      if (te.endsWith(VIRAMA)) map.set(`${te.slice(0, -1)}ు`, english);
    }
  }
  // Several of a thing, the English way ("కార్డ్స్") and the Telugu one ("కార్డులు"): both are "cards". What is written out above stays.
  for (const [te, english] of [...map]) {
    if (!/^[a-z]+$/.test(english) || english.endsWith("s")) continue;
    for (const some of [`${te}స్`, `${te}లు`]) if (!map.has(some)) map.set(some, plural(english));
  }
  return map;
})();
const LONGEST = Math.max(...[...LOANS.keys()].map((k) => k.length));

/** The endings that say there are several, and what is left of each after an English plural: "ఎంట్రీలన్నీ" is "entries anni". */
const SEVERAL: Record<string, string> = { లు: "", ల: "", లలో: "lo", ల్లో: "lo", లకి: "ki", లకు: "ku", లతో: "tho", లను: "nu", లని: "ni", లకోసం: "kosam", లన్నీ: "anni" };
/** What Telugu joins to the end of a word: "cash lo", "bank nundi", "account ki". Longest first. */
const ENDINGS = [
  ...Object.keys(SEVERAL), "లోనుంచి", "లోనుండి", "లోంచి", "నుంచి", "నుండి", "లోకి", "లోనే", "కోసం", "గానే", "తోనే", "కైనా", "గారికి", "గారు", "గారూ", "గారి", "లో", "కి", "కు", "తో", "ని", "ను", "గా", "కే", "దే", "దా", "నా", "ది", "ై", "ే", "ా", "ూ",
].sort((a, b) => b.length - a.length);
/** An ending in letters. It is not the first syllable of anything, so its long "a" is written once: "correct ga", "cash na?". */
const joined = (rest: string): string => AS_TYPED[rest] ?? spell(rest).replace(/^([a-z]+?)aa/, "$1a");

/** An English word in Telugu letters, with or without a Telugu ending; null when it is neither. */
function loan(word: string): string | null {
  const whole = LOANS.get(word);
  if (whole) return whole;
  for (let end = Math.min(word.length - 1, LONGEST); end >= 2; end--) {
    const english = LOANS.get(word.slice(0, end)) ?? LOANS.get(`${word.slice(0, end)}${VIRAMA}`);
    if (!english) continue;
    const rest = word.slice(end);
    if (!ENDINGS.includes(rest)) continue;
    if (rest in SEVERAL) return `${plural(english)} ${SEVERAL[rest]}`.trim();
    // A bare vowel is only emphasis or a question ("సేవేనా"): the word stays as it is.
    return /^[ాూేై]$/.test(rest) ? english : `${english} ${joined(rest)}`;
  }
  return null;
}

// ── Numbers said in words ────────────────────────────────────────────────────────────────────────

const ONES: Record<string, number> = {
  సున్నా: 0, ఒకటి: 1, ఒక్కటి: 1, ఒక్క: 1, ఒక: 1, రెండు: 2, రెండ: 2, మూడు: 3, మూడ: 3, నాలుగు: 4, నాలుగ: 4, నాల్గు: 4, ఐదు: 5, అయిదు: 5, ఐద: 5, ఆరు: 6, ఏడు: 7, ఎనిమిది: 8, ఎనిమిద: 8, తొమ్మిది: 9, పది: 10,
  పదకొండు: 11, పన్నెండు: 12, పదమూడు: 13, పద్నాలుగు: 14, పదునాలుగు: 14, పదిహేను: 15, పదిహేన: 15, పదహారు: 16, పదహార: 16, పదహార్లు: 16, పదిహేడు: 17, పదహేడు: 17, పద్దెనిమిది: 18, పదెనిమిది: 18, పందొమ్మిది: 19, పంతొమ్మిది: 19,
  ఇరవై: 20, ముప్పై: 30, ముప్ఫై: 30, నలభై: 40, నలబై: 40, యాభై: 50, యాబై: 50, అరవై: 60, డెబ్బై: 70, డెబ్భై: 70, ఎనభై: 80, ఎనబై: 80, తొంభై: 90, తొంబై: 90,
};
const SCALES: Record<string, number> = {
  వందలు: 100, వందల: 100, వందలా: 100, వంద: 100, నూట: 100, న్నూట: 100, నూరు: 100, వెయ్యి: 1000, వేలు: 1000, వేల: 1000, లక్షలు: 100_000, లక్షల: 100_000, లక్ష: 100_000, కోట్లు: 10_000_000, కోట్ల: 10_000_000, కోటి: 10_000_000,
  // With the long vowel that joins what follows: "లక్షా యాభై వేలు" is one amount, and was read as 50,000.
  వందా: 100, వెయ్యీ: 1000, వేయి: 1000, వేలా: 1000, లక్షా: 100_000, లక్షలా: 100_000, కోటీ: 10_000_000, కోట్లా: 10_000_000,
};
// "యాభై" is written "యాభయ్" and "యాభయ్యి" as well.
for (const [ten, value] of Object.entries(ONES)) if (ten.endsWith("ై")) for (const end of ["య్", "య్యి", "యి"]) ONES[ten.slice(0, -1) + end] ??= value;
// And said in one breath with what follows: "ఇరవయ్యైదు", "డెబ్బయారు".
for (const [ten, value] of Object.entries(ONES)) if (ten.endsWith("ై")) {
  for (const [one, n] of [["ొకటి", 1], ["ైదు", 5], ["ారు", 6], ["ేడు", 7], ["ెనిమిది", 8]] as const) for (const by of ["య్య", "య"]) ONES[ten.slice(0, -1) + by + one] ??= value + n;
}
/** A part of a lakh or a thousand: "అర లక్ష", "ముప్పావు లక్ష". Only before a scale; "అర కిలో" is no money. */
const SHARES: Record<string, number> = { అర: 0.5, పావు: 0.25, ముప్పావు: 0.75 };
Object.assign(ONES, SHARES);
/** "మూడొందలు", as hundreds are really said: the number and its hundreds in one. */
const HUNDREDS: Record<string, number> = {
  రెండ: 2, మూడ: 3, నాలుగ: 4, ఐద: 5, అయిద: 5, ఆర: 6, ఏడ: 7, ఎనిమిద: 8, తొమ్మిద: 9, పదకొండ: 11, పన్నెండ: 12, పదమూడ: 13, పద్నాలుగ: 14, పదిహేన: 15, పదహార: 16, పదిహేడ: 17, పద్దెనిమిద: 18,
};
const SAID_HUNDREDS = new RegExp(`^(${Object.keys(HUNDREDS).join("|")})ొందల(?:ు|ా)?`, "u");
/** "And a half": రెండున్నర, ఒకటిన్నర, వెయ్యిన్నర. */
const HALF = "న్నర";
const PIECES = [...Object.keys(ONES), ...Object.keys(SCALES), HALF].sort((a, b) => b.length - a.length);

interface Part { value?: number; scale?: number; half?: boolean }

/** A written word as the number words it is made of ("మూడువందల" is two), with what is left at its end; null when it is no number. */
function numberParts(word: string): { parts: Part[]; rest: string } | null {
  const short = SAID_HUNDREDS.exec(word), parts: Part[] = short ? [{ value: HUNDREDS[short[1]] }, { scale: 100 }] : [];
  let left = short ? word.slice(short[0].length) : word;
  while (left) {
    const piece = PIECES.find((p) => left.startsWith(p));
    if (!piece) break;
    const next = left.slice(piece.length);
    // Not in the middle of a syllable: "వేలం" (an auction) is not "వేల" + "ం", "పదిలం" not "పది".
    if (next && /^[\u{0C3E}-\u{0C56}\u{0C02}\u{0C03}]/u.test(next) && !next.startsWith(HALF) && !next.startsWith("న్నూట")) break;
    parts.push(piece === HALF ? { half: true } : piece in SCALES ? { scale: SCALES[piece] } : { value: ONES[piece] });
    left = next;
  }
  if (parts.length === 0) return null;
  if (left && !ENDINGS.includes(left)) return null;
  // "అరలు" are shelves.
  if (!(word in SHARES) && parts.some((p, i) => p.value !== undefined && p.value % 1 !== 0 && !parts[i + 1]?.scale)) return null;
  return { parts, rest: left };
}

function valueOf(parts: Part[]): number {
  let total = 0, now = 0, open = false;
  for (const [i, p] of parts.entries()) {
    if (p.half) {
      if (parts[i - 1]?.scale === 100) { now += 50; continue; } // "వందన్నర" is 150
      // "రెండున్నర వేలు" is 2.5 thousand; "వెయ్యిన్నర" one and a half thousand.
      if (open) now += 0.5; else { const last = [...parts.slice(0, i)].reverse().find((x) => x.scale)?.scale ?? 1; total += last / 2; }
    } else if (p.scale === 100) { now = (open ? now : 1) * 100; open = true; }
    else if (p.scale === 10_000_000) { total = (total + now || 1) * p.scale; now = 0; open = false; }
    else if (p.scale) { total += (open ? now : 1) * p.scale; now = 0; open = false; }
    else { now += p.value ?? 0; open = true; }
  }
  return total + now;
}

const RUPEES = /^(రూపాయలు|రూపాయల|రూపాయలా|రూపాయి|రూపాయిలు|రూపాయ|రూపాయీ|రూపీస్|రుపీస్)(.*)$/u;
const PAISE_WORD = /^(పైసలు|పైసల|పైసా)(.*)$/u;
/** 2,12,437: grouped as it is written here. */
export const indianDigits = (n: number): string => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
/** An amount: with paise there are two of them ("16,084.50"), as everywhere in the book. */
export const amountDigits = (n: number): string => n.toLocaleString("en-IN", { minimumFractionDigits: Math.round(n * 100) % 100 ? 2 : 0, maximumFractionDigits: 2 });

// ── A whole line ─────────────────────────────────────────────────────────────────────────────────

interface Token { word: string; before: string; after: string; /** Joined to the word with a mark of its own: "గోవర్ధన్‌కి" is "Govardhan ki". */ tail?: string }
const EDGE = /^([^\p{L}\p{N}\p{M}₹]*)(.*?)([^\p{L}\p{N}\p{M}%]*)$/su;

const ending = (rest: string): string => (rest ? ` ${joined(rest)}` : "");

const FIGURES = /^₹?[\d,]*\d(?:\.\d+)?$/;

/**
 * Does a number go on with these? Its parts only ever get smaller ("రెండు లక్షల ముప్పై వేల ఐదు"), so what does not begins another one: "పది పదిహేను
 * రోజులు" are ten or fifteen days, not 25. `after`: the scale that comes too late belongs, with the count before it, to the next number.
 */
class Descent {
  private big = Infinity;
  private hundreds = false;
  /** The count since the last scale, and whether another may join it: "ఇరవై" + "ఐదు". */
  private count: number | null = null;
  private round = false;

  takes(p: Part, figures: boolean): "yes" | "no" | "after" {
    if (p.half) { this.round = false; this.count ??= 0; return "yes"; }
    if (p.value !== undefined) {
      if (this.count === null ? p.value >= (this.hundreds ? 100 : this.big) : !(this.round && !figures && p.value > 0 && p.value < 10)) return "no";
      this.round = this.count === null && !figures && p.value >= 20 && p.value % 10 === 0;
      this.count = (this.count ?? 0) + p.value;
      return "yes";
    }
    if (p.scale === 100 ? this.hundreds || (this.count ?? 1) >= 100 : p.scale! >= this.big) return "after";
    if (p.scale === 100) this.hundreds = true; else { this.big = p.scale!; this.hundreds = false; }
    this.count = null;
    return "yes";
  }
}

/**
 * The number that begins at this word, up to a comma or the end of the sentence: in words, in figures, or in both at once, as Google's ear writes it
 * ("10 వేల రూపాయలు", "మూడు వందల 50"). `next` is the word after it, `rest` what was joined to its last word.
 */
function numberAt(tokens: Token[], i: number): { value: number; next: number; words: boolean; rest: string } | null {
  if (!tokens[i]?.word) return null;
  const found: Part[] = [], falls = new Descent();
  // As far as the last scale the number is whole.
  let next = i, rest = "", words = false, whole = { next: i, parts: 0 };
  for (; next < tokens.length; next++) {
    const written = FIGURES.test(tokens[next].word) ? Number(tokens[next].word.replace(/[₹,]/g, "")) : null;
    const n = written === null ? numberParts(tokens[next].word) : { parts: [{ value: written }], rest: "" };
    if (!n || (next > i && tokens[next].before)) break;
    // "ఒక" is "a" unless a scale follows: "ఒక entry", but "ఒక లక్ష".
    if (/^ఒక్?క$/.test(tokens[next].word) || tokens[next].word in SHARES) {
      const after = tokens[next + 1] && !tokens[next].after ? numberParts(tokens[next + 1].word) : null;
      if (!after?.parts[0]?.scale) break;
    }
    const goes = n.parts.map((p) => falls.takes(p, written !== null)).find((a) => a !== "yes");
    if (goes) {
      if (goes === "after" && whole.parts > 0) { next = whole.next; found.length = whole.parts; }
      break;
    }
    found.push(...n.parts);
    words ||= written === null;
    rest = n.rest;
    if (n.parts.some((p) => p.scale)) whole = { next: next + 1, parts: found.length };
    if (rest || tokens[next].after) { next++; break; }
  }
  return found.length > 0 ? { value: Math.round(valueOf(found) * 100) / 100, next, words, rest } : null;
}

/** Figures and the word after them are often written as one ("5వేలు", "యాభైరూపాయలు"), rupees also as "రూ. 500", and two sentences with nothing between them. */
const apart = (text: string): string => text.replace(/రూ\.?\s*(?=\d)/gu, "₹").replace(/([\u0C00-\u0C7F][.!?।])(?=\p{L})|(\d[.!?।])(?=[\u0C05-\u0C39])/gu, "$1$2 ").replace(/(\d)(?=(?:వంద|వేల|లక్ష|కోట|రూపా))/gu, "$1 ").replace(/(\p{L}\p{M}*)(?=రూపాయ)/gu, "$1 ");

/** What is danced: "వెయ్యి" after it is the verb. */
const STEPS = /^(డ్?యా?ా?న్స|స్టెప్)/u;

/** What somebody said, as the team would type it. `more`: the sentence is still being said, and a number at its end waits until it is whole. */
export function tenglish(text: string, more = false): string {
  if (!hasTelugu(text)) return text;
  const tokens: Token[] = apart(text).split(/\s+/).filter(Boolean).map((raw) => {
    const [, before, word, after] = EDGE.exec(raw)!;
    const cut = word.search(JOINERS), tail = cut > 0 ? bare(word.slice(cut)) : "";
    const whole = bare(word);
    return tail && ENDINGS.includes(tail) && !loan(whole) && !numberParts(whole) ? { word: bare(word.slice(0, cut)), before, after, tail } : { word: whole, before, after };
  });
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    // "డాన్స్ వెయ్యి" is "dance!", not a thousand: the same word is both.
    const t = tokens[i], n = t.word === "వెయ్యి" && STEPS.test(tokens[i - 1]?.word ?? "") ? null : numberAt(tokens, i);
    if (n) {
      const { value, next } = n;
      const closes = n.words && !!(n.rest || tokens[next - 1].after);
      if (more && next === tokens.length && !n.rest && !tokens[next - 1].after) break;
      const money = !closes && tokens[next] && !tokens[next].before ? RUPEES.exec(tokens[next].word) : null;
      if (money) {
        // "… rupees 50 paise" is one amount.
        const small = money[2] || tokens[next].after || !Number.isInteger(value) ? null : numberAt(tokens, next + 1);
        const paise = small && Number.isInteger(small.value) && small.value > 0 && small.value < 100 && !small.rest && !tokens[small.next - 1].after && PAISE_WORD.exec(tokens[small.next]?.word ?? "");
        const last = paise ? small!.next : next;
        out.push(`${t.before}₹${paise ? indianDigits(value) : amountDigits(value)}${paise ? `.${String(small!.value).padStart(2, "0")}` : ""}${ending((paise || money)[2])}${tokens[last].after}`);
        i = last;
        continue;
      }
      const paise = !closes && tokens[next] && PAISE_WORD.exec(tokens[next].word);
      if (n.words && (value >= 11 || paise)) {
        out.push(`${t.before}${t.word.startsWith("₹") ? "₹" : ""}${indianDigits(value)}${ending(n.rest)}${tokens[next - 1].after}`);
        i = next - 1;
        continue;
      }
      if (!n.words) { out.push(`${t.before}${t.word}${t.after}`); continue; }
      // A small number of things stays a word: "rendu entries".
    }
    // "add" is what is done, "ad" what is made: the verb after it tells.
    const verb = /^(చే|చెయ్|పెట్ట)/.test(tokens[i + 1]?.word ?? "") && !t.after;
    const word = t.word === "యాడ్" && verb ? "add" : t.word === "చెక్" && verb ? "check" : hasTelugu(t.word) ? AS_TYPED[t.word] ?? loan(t.word) ?? spell(t.word) : t.word;
    out.push(`${t.before}${word}${ending(t.tail ?? "")}${t.after}`);
  }
  return out.join(" ").replace(/(^|[.!?।]\s+)(\p{Ll})/gu, (_, gap: string, first: string) => gap.replace("।", ".") + first.toUpperCase());
}
