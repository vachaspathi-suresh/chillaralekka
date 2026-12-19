import { Roommate } from '../types';

export const INITIAL_ROOMMATES: Roommate[] = [
  {
    id: 'user-1',
    name: 'Suraj',
    nickname: 'Bava',
    avatar: '😎',
    upi_id: 'suraj@upi',
    phone: '9876543210',
    color: '#F59E0B'
  },
  {
    id: 'user-2',
    name: 'Vamsi',
    nickname: 'Daanaveera Karna',
    avatar: '👑',
    upi_id: 'vamsi@okaxis',
    phone: '9848032919',
    color: '#10B981'
  },
  {
    id: 'user-3',
    name: 'Charan',
    nickname: 'Kanjoos Master',
    avatar: '🪙',
    upi_id: 'charan@ybl',
    phone: '9988776655',
    color: '#EC4899'
  },
  {
    id: 'user-4',
    name: 'Akhil',
    nickname: 'Biryani Raja',
    avatar: '🍗',
    upi_id: 'akhil@icici',
    phone: '9123456780',
    color: '#8B5CF6'
  }
];

export const TELUGU_MEME_QUOTES = {
  youOwe: [
    "Repu istha mama ani cheppav ga... eppudu aa repu?",
    "Dabbulu ivvadam ledani evadannadu? Eppudo cheppaledu anthe!",
    "Bhayya, nee account lo nunchi chillara transfer cheyyi ventane!",
    "Appu chesi pappu koodu annaru peddhalu... kani appu theerchali ga!",
    "Atm card intlo marchipoya ane routine dialog vaddu bava!"
  ],
  youAreOwed: [
    "Neeku raavalsina chillara undhi... velli vasool chesko!",
    "Daanaveera Soora Karna laaga swipelu chesav ga, ippudu adugu!",
    "Lekka thelani dabbulu kalalo kooda raavu... Gurtucheyyi kottu!",
    "Andaru kalisi nee meeda pettaru kharchu... Vasool Raja avvu!"
  ],
  zeroBalance: [
    "Shantham... Paapam samanam! Evvadu evadiki ivvanakkarledu! 🕊️",
    "Zero balance! Andaru pathithule ee roju ki!",
    "Lekka thelipoindi! Brahmi laaga kurchuni tea taagandi!",
    "Room lo no pending dues! Pandaga cheskondi bachelors!"
  ],
  markPaid: [
    "GPay kottesanu mama! Confirm chesko!",
    "Dabbulu pampincha bro, screen chusi ok kottu!",
    "Naa side nunchi account clear, approval ivvu bava!"
  ],
  rejectedPayment: [
    "Mosam! Dabbulu raledhu ani reject chesaru!",
    "Screen shot chupinchu mama, amount padaledhu anta!",
    "Athadu Kota dialogue: 'Chuste telsipotundhi ga fraud ani!'"
  ],
  confirmedPayment: [
    "Lekka thelindi! Jai Jawan, Jai Kisan!",
    "Swaha! Account cleared successfully! 🎉",
    "Idhi ra ma bava ante... Dabbulu padipoyayi!"
  ]
};

export const getRandomQuote = (type: keyof typeof TELUGU_MEME_QUOTES): string => {
  const quotes = TELUGU_MEME_QUOTES[type];
  const index = Math.floor(Math.random() * quotes.length);
  return quotes[index];
};
