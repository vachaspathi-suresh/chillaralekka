import { Category } from '../types';

export const CATEGORIES: Category[] = [
  {
    id: 'groceries',
    name: 'Kirana & Doodh',
    sub: 'Groceries, milk, eggs, bread',
    icon: '🛒',
    color: 'from-emerald-500 to-teal-600',
  },
  {
    id: 'food',
    name: 'Dawat & Biryani',
    sub: 'Single biryani, Swiggy, Zomato',
    icon: '🍗',
    color: 'from-amber-500 to-orange-600',
  },
  {
    id: 'bills',
    name: 'Owner ki Samarpana',
    sub: 'Room Rent, Electricity bill, Wi-Fi',
    icon: '⚡',
    color: 'from-blue-500 to-indigo-600',
  },
  {
    id: 'chai',
    name: 'Chai & Chillara',
    sub: 'Evening tea, biscuits, snacks',
    icon: '☕',
    color: 'from-rose-500 to-pink-600',
  },
  {
    id: 'household',
    name: 'Room Avasaralu',
    sub: 'Water Can, Dustbin covers',
    icon: '🧹',
    color: 'from-purple-500 to-violet-600',
  },
  {
    id: 'party',
    name: 'Mandhu & Chindhu',
    sub: 'Weekend party, snacks, drinks',
    icon: '🎉',
    color: 'from-yellow-500 to-amber-600',
  },
  {
    id: 'other',
    name: 'Misc/Itara Kharchulu',
    sub: 'Auto, rapido, medicine, etc.',
    icon: '📦',
    color: 'from-slate-500 to-gray-600',
  },
];
