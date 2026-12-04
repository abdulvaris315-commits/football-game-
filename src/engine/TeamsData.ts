import type { ClubDefinition, ClubId, ClubPlayerSpec, PresetClubId } from './types';

export const CLUB_ORDER: PresetClubId[] = [
  'galactico',
  'total_control',
  'joga_bonito',
  'tiki_taka',
  'twin_press',
  'box_to_box',
  'all_out_attack',
];

export const LEGENDARY_CLUBS: Record<PresetClubId, ClubDefinition> = {
  galactico: {
    id: 'galactico',
    name: 'The Galáctico Counter-Attack',
    shortCode: 'GAL',
    kitLabel: 'White & Gold',
    defaultFormation: '3-2-1',
    tacticalStyle: 'Lightning transitions led by CR7 with steel-lined counter-pressing.',
    kitColors: {
      primary: 0xf8fafc,
      trim: 0xd4af37,
      shorts: 0xe2e8f0,
      boot: 0xd4af37,
      gkPrimary: 0x0f766e,
      primaryHex: '#f8fafc',
      trimHex: '#d4af37',
    },
    players: [
      {
        name: 'Gianluigi Buffon',
        shortName: 'Buffon',
        number: 1,
        positionTag: 'GK',
        role: 'GK',
        hairstyle: 'curtain',
        hairColor: 0x222222,
        attributes: { pace: 0.94, shooting: 0.9, passing: 0.96, defending: 1.08, dribbling: 0.9 },
      },
      {
        name: 'Roberto Carlos',
        shortName: 'R. Carlos',
        number: 6,
        positionTag: 'LWB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.08, shooting: 1.12, passing: 1.02, defending: 1.01, dribbling: 1.0 },
      },
      {
        name: 'Paolo Maldini',
        shortName: 'Maldini',
        number: 3,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'curtain',
        hairColor: 0x2a1d17,
        attributes: { pace: 0.98, shooting: 0.9, passing: 1.0, defending: 1.14, dribbling: 0.96 },
      },
      {
        name: 'Cafu',
        shortName: 'Cafu',
        number: 2,
        positionTag: 'RWB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.07, shooting: 0.95, passing: 1.04, defending: 1.04, dribbling: 1.02 },
      },
      {
        name: 'Luka Modrić',
        shortName: 'Modrić',
        number: 10,
        positionTag: 'CM',
        role: 'MID',
        hairstyle: 'curtain',
        hairColor: 0xb88c4a,
        attributes: { pace: 0.98, shooting: 1.02, passing: 1.13, defending: 0.97, dribbling: 1.09 },
      },
      {
        name: "N'Golo Kanté",
        shortName: 'Kanté',
        number: 7,
        positionTag: 'CDM',
        role: 'CDM',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.05, shooting: 0.92, passing: 1.02, defending: 1.12, dribbling: 1.02 },
      },
      {
        name: 'Cristiano Ronaldo',
        shortName: 'CR7',
        number: 7,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'mohawk',
        hairColor: 0x1b1b1b,
        attributes: { pace: 1.1, shooting: 1.15, passing: 1.01, defending: 0.88, dribbling: 1.09 },
      },
    ],
    bench: [
      {
        name: 'Karim Benzema',
        shortName: 'Benzema',
        number: 9,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.02, shooting: 1.11, passing: 1.08, defending: 0.86, dribbling: 1.07 },
      },
      {
        name: 'Toni Kroos',
        shortName: 'Kroos',
        number: 8,
        positionTag: 'CM',
        role: 'MID',
        hairstyle: 'curtain',
        hairColor: 0xb88c4a,
        attributes: { pace: 0.92, shooting: 1.04, passing: 1.15, defending: 0.96, dribbling: 1.05 },
      },
      {
        name: 'Gareth Bale',
        shortName: 'Bale',
        number: 11,
        positionTag: 'RW',
        role: 'FWD',
        hairstyle: 'topknot',
        hairColor: 0x3b271c,
        attributes: { pace: 1.14, shooting: 1.1, passing: 1.01, defending: 0.88, dribbling: 1.05 },
      },
      {
        name: 'Pepe',
        shortName: 'Pepe',
        number: 3,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.01, shooting: 0.88, passing: 0.96, defending: 1.12, dribbling: 0.92 },
      },
      {
        name: 'Casemiro',
        shortName: 'Casemiro',
        number: 14,
        positionTag: 'CDM',
        role: 'CDM',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 0.95, shooting: 0.99, passing: 1.01, defending: 1.13, dribbling: 0.96 },
      },
    ],
  },

  total_control: {
    id: 'total_control',
    name: 'The Total Control 4-3-3 Holding',
    shortCode: 'TOT',
    kitLabel: 'Red & White',
    defaultFormation: '2-1-3',
    tacticalStyle: 'Busquets anchors a devastating front three of Messi, Henry & R9.',
    kitColors: {
      primary: 0xdc2626,
      trim: 0xf8fafc,
      shorts: 0xf8fafc,
      boot: 0xef4444,
      gkPrimary: 0xfacc15,
      primaryHex: '#dc2626',
      trimHex: '#f8fafc',
    },
    players: [
      {
        name: 'Manuel Neuer',
        shortName: 'Neuer',
        number: 1,
        positionTag: 'GK',
        role: 'GK',
        hairstyle: 'fade',
        hairColor: 0xb88c4a,
        attributes: { pace: 0.98, shooting: 0.92, passing: 1.05, defending: 1.09, dribbling: 0.94 },
      },
      {
        name: 'Franz Beckenbauer',
        shortName: 'Beckenbauer',
        number: 5,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'curtain',
        hairColor: 0x3b271c,
        attributes: { pace: 0.99, shooting: 0.97, passing: 1.09, defending: 1.12, dribbling: 1.04 },
      },
      {
        name: 'Virgil van Dijk',
        shortName: 'Van Dijk',
        number: 4,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'topknot',
        hairColor: 0x1b1b1b,
        attributes: { pace: 1.0, shooting: 0.94, passing: 1.02, defending: 1.13, dribbling: 0.95 },
      },
      {
        name: 'Sergio Busquets',
        shortName: 'Busquets',
        number: 5,
        positionTag: 'CDM',
        role: 'CDM',
        hairstyle: 'fade',
        hairColor: 0x222222,
        attributes: { pace: 0.92, shooting: 0.91, passing: 1.12, defending: 1.09, dribbling: 1.05 },
      },
      {
        name: 'Thierry Henry',
        shortName: 'Henry',
        number: 14,
        positionTag: 'LW',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.11, shooting: 1.09, passing: 1.03, defending: 0.88, dribbling: 1.09 },
      },
      {
        name: 'Ronaldo Nazário',
        shortName: 'R9',
        number: 9,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.12, shooting: 1.14, passing: 0.99, defending: 0.86, dribbling: 1.13 },
      },
      {
        name: 'Lionel Messi',
        shortName: 'Messi',
        number: 10,
        positionTag: 'RW',
        role: 'FWD',
        hairstyle: 'curtain',
        hairColor: 0x2a1d17,
        attributes: { pace: 1.06, shooting: 1.14, passing: 1.14, defending: 0.87, dribbling: 1.15 },
      },
    ],
    bench: [
      {
        name: 'Luis Suárez',
        shortName: 'Suárez',
        number: 9,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x222222,
        attributes: { pace: 1.03, shooting: 1.13, passing: 1.04, defending: 0.9, dribbling: 1.07 },
      },
      {
        name: 'Frank Rijkaard',
        shortName: 'Rijkaard',
        number: 8,
        positionTag: 'CDM',
        role: 'CDM',
        hairstyle: 'afro',
        hairColor: 0x181818,
        attributes: { pace: 0.98, shooting: 0.98, passing: 1.08, defending: 1.11, dribbling: 1.01 },
      },
      {
        name: 'Mohamed Salah',
        shortName: 'Salah',
        number: 11,
        positionTag: 'RW',
        role: 'FWD',
        hairstyle: 'afro',
        hairColor: 0x181818,
        attributes: { pace: 1.12, shooting: 1.1, passing: 1.03, defending: 0.87, dribbling: 1.1 },
      },
      {
        name: 'Ronald Koeman',
        shortName: 'Koeman',
        number: 4,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'curtain',
        hairColor: 0xb88c4a,
        attributes: { pace: 0.93, shooting: 1.1, passing: 1.07, defending: 1.07, dribbling: 0.96 },
      },
      {
        name: 'Robert Lewandowski',
        shortName: 'Lewy',
        number: 9,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x2a1d17,
        attributes: { pace: 1.01, shooting: 1.14, passing: 1.0, defending: 0.88, dribbling: 1.04 },
      },
    ],
  },

  joga_bonito: {
    id: 'joga_bonito',
    name: 'The Joga Bonito Diamond',
    shortCode: 'JOG',
    kitLabel: 'Navy & Yellow',
    defaultFormation: '2-1-2-1',
    tacticalStyle: 'Zidane and Ronaldinho weave magic behind Mbappé in a flair diamond.',
    kitColors: {
      primary: 0x1e3a8a,
      trim: 0xfacc15,
      shorts: 0x0f172a,
      boot: 0xfacc15,
      gkPrimary: 0x10b981,
      primaryHex: '#1e3a8a',
      trimHex: '#facc15',
    },
    players: [
      {
        name: 'Iker Casillas',
        shortName: 'Casillas',
        number: 1,
        positionTag: 'GK',
        role: 'GK',
        hairstyle: 'fade',
        hairColor: 0x222222,
        attributes: { pace: 0.96, shooting: 0.89, passing: 0.95, defending: 1.09, dribbling: 0.9 },
      },
      {
        name: 'Sergio Ramos',
        shortName: 'Ramos',
        number: 4,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'topknot',
        hairColor: 0x222222,
        attributes: { pace: 1.02, shooting: 1.01, passing: 1.02, defending: 1.11, dribbling: 0.97 },
      },
      {
        name: 'Carles Puyol',
        shortName: 'Puyol',
        number: 5,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'afro',
        hairColor: 0x2a1d17,
        attributes: { pace: 0.98, shooting: 0.9, passing: 0.97, defending: 1.13, dribbling: 0.93 },
      },
      {
        name: 'Patrick Vieira',
        shortName: 'Vieira',
        number: 4,
        positionTag: 'CDM',
        role: 'CDM',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.02, shooting: 0.98, passing: 1.05, defending: 1.11, dribbling: 1.01 },
      },
      {
        name: 'Zinedine Zidane',
        shortName: 'Zidane',
        number: 5,
        positionTag: 'CAM',
        role: 'CAM',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 0.99, shooting: 1.08, passing: 1.13, defending: 0.95, dribbling: 1.14 },
      },
      {
        name: 'Ronaldinho',
        shortName: 'Ronaldinho',
        number: 10,
        positionTag: 'CAM',
        role: 'CAM',
        hairstyle: 'afro',
        hairColor: 0x181818,
        attributes: { pace: 1.05, shooting: 1.08, passing: 1.11, defending: 0.88, dribbling: 1.15 },
      },
      {
        name: 'Kylian Mbappé',
        shortName: 'Mbappé',
        number: 7,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.15, shooting: 1.1, passing: 1.01, defending: 0.87, dribbling: 1.1 },
      },
    ],
    bench: [
      {
        name: 'Kaká',
        shortName: 'Kaká',
        number: 22,
        positionTag: 'CAM',
        role: 'CAM',
        hairstyle: 'curtain',
        hairColor: 0x3b271c,
        attributes: { pace: 1.09, shooting: 1.07, passing: 1.09, defending: 0.9, dribbling: 1.11 },
      },
      {
        name: 'Vinícius Jr.',
        shortName: 'Vini Jr',
        number: 7,
        positionTag: 'LW',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.15, shooting: 1.04, passing: 1.03, defending: 0.86, dribbling: 1.14 },
      },
      {
        name: 'Claude Makélélé',
        shortName: 'Makélélé',
        number: 6,
        positionTag: 'CDM',
        role: 'CDM',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.0, shooting: 0.88, passing: 1.02, defending: 1.14, dribbling: 0.98 },
      },
      {
        name: 'Lilian Thuram',
        shortName: 'Thuram',
        number: 21,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.03, shooting: 0.89, passing: 0.98, defending: 1.12, dribbling: 0.94 },
      },
      {
        name: 'Romário',
        shortName: 'Romário',
        number: 11,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.07, shooting: 1.14, passing: 0.99, defending: 0.85, dribbling: 1.12 },
      },
    ],
  },

  tiki_taka: {
    id: 'tiki_taka',
    name: 'The Tiki-Taka Possession Machine',
    shortCode: 'TIK',
    kitLabel: 'Sky Blue & Maroon',
    defaultFormation: '2-3-1',
    tacticalStyle: 'Relentless passing triangles with Xavi, Iniesta, KDB & Pelé up top.',
    kitColors: {
      primary: 0x38bdf8,
      trim: 0x881337,
      shorts: 0x0c4a6e,
      boot: 0x881337,
      gkPrimary: 0xa3e635,
      primaryHex: '#38bdf8',
      trimHex: '#881337',
    },
    players: [
      {
        name: 'Ederson',
        shortName: 'Ederson',
        number: 31,
        positionTag: 'GK',
        role: 'GK',
        hairstyle: 'fade',
        hairColor: 0x1b1b1b,
        attributes: { pace: 0.95, shooting: 0.92, passing: 1.1, defending: 1.05, dribbling: 0.95 },
      },
      {
        name: 'Alessandro Nesta',
        shortName: 'Nesta',
        number: 13,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'curtain',
        hairColor: 0x222222,
        attributes: { pace: 0.99, shooting: 0.88, passing: 1.01, defending: 1.13, dribbling: 0.96 },
      },
      {
        name: 'William Saliba',
        shortName: 'Saliba',
        number: 2,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.03, shooting: 0.9, passing: 1.02, defending: 1.09, dribbling: 0.96 },
      },
      {
        name: 'Andrés Iniesta',
        shortName: 'Iniesta',
        number: 8,
        positionTag: 'LM',
        role: 'MID',
        hairstyle: 'fade',
        hairColor: 0x222222,
        attributes: { pace: 1.0, shooting: 1.02, passing: 1.14, defending: 0.94, dribbling: 1.14 },
      },
      {
        name: 'Xavi Hernández',
        shortName: 'Xavi',
        number: 6,
        positionTag: 'CM',
        role: 'CAM',
        hairstyle: 'fade',
        hairColor: 0x222222,
        attributes: { pace: 0.96, shooting: 0.98, passing: 1.15, defending: 0.98, dribbling: 1.11 },
      },
      {
        name: 'Kevin De Bruyne',
        shortName: 'KDB',
        number: 17,
        positionTag: 'RM',
        role: 'MID',
        hairstyle: 'curtain',
        hairColor: 0xb88c4a,
        attributes: { pace: 1.0, shooting: 1.09, passing: 1.15, defending: 0.95, dribbling: 1.06 },
      },
      {
        name: 'Pelé',
        shortName: 'Pelé',
        number: 10,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'afro',
        hairColor: 0x181818,
        attributes: { pace: 1.1, shooting: 1.14, passing: 1.07, defending: 0.9, dribbling: 1.14 },
      },
    ],
    bench: [
      {
        name: 'David Silva',
        shortName: 'D. Silva',
        number: 21,
        positionTag: 'CAM',
        role: 'CAM',
        hairstyle: 'curtain',
        hairColor: 0x222222,
        attributes: { pace: 0.97, shooting: 1.01, passing: 1.13, defending: 0.93, dribbling: 1.13 },
      },
      {
        name: 'Pedri',
        shortName: 'Pedri',
        number: 8,
        positionTag: 'CM',
        role: 'MID',
        hairstyle: 'curtain',
        hairColor: 0x2a1d17,
        attributes: { pace: 0.99, shooting: 0.96, passing: 1.12, defending: 0.96, dribbling: 1.12 },
      },
      {
        name: 'Sergio Agüero',
        shortName: 'Agüero',
        number: 10,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x222222,
        attributes: { pace: 1.06, shooting: 1.12, passing: 1.01, defending: 0.86, dribbling: 1.09 },
      },
      {
        name: 'Yaya Touré',
        shortName: 'Y. Touré',
        number: 42,
        positionTag: 'CM',
        role: 'MID',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.02, shooting: 1.09, passing: 1.07, defending: 1.05, dribbling: 1.05 },
      },
      {
        name: 'Gerard Piqué',
        shortName: 'Piqué',
        number: 3,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'curtain',
        hairColor: 0x2a1d17,
        attributes: { pace: 0.95, shooting: 0.92, passing: 1.04, defending: 1.1, dribbling: 0.96 },
      },
    ],
  },

  twin_press: {
    id: 'twin_press',
    name: 'The Twin-Striker Press',
    shortCode: 'TWN',
    kitLabel: 'Royal Blue & White',
    defaultFormation: '3-1-2',
    tacticalStyle: 'Maradona creates chaos alongside Haaland’s physical strike power.',
    kitColors: {
      primary: 0x2563eb,
      trim: 0xf8fafc,
      shorts: 0x1e3a8a,
      boot: 0xf8fafc,
      gkPrimary: 0xf97316,
      primaryHex: '#2563eb',
      trimHex: '#f8fafc',
    },
    players: [
      {
        name: 'Peter Schmeichel',
        shortName: 'Schmeichel',
        number: 1,
        positionTag: 'GK',
        role: 'GK',
        hairstyle: 'fade',
        hairColor: 0xb88c4a,
        attributes: { pace: 0.93, shooting: 0.9, passing: 0.96, defending: 1.11, dribbling: 0.9 },
      },
      {
        name: 'Marcelo',
        shortName: 'Marcelo',
        number: 12,
        positionTag: 'LWB',
        role: 'DEF',
        hairstyle: 'afro',
        hairColor: 0x181818,
        attributes: { pace: 1.05, shooting: 0.99, passing: 1.07, defending: 1.0, dribbling: 1.09 },
      },
      {
        name: 'Fabio Cannavaro',
        shortName: 'Cannavaro',
        number: 5,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.02, shooting: 0.89, passing: 0.99, defending: 1.13, dribbling: 0.95 },
      },
      {
        name: 'Philipp Lahm',
        shortName: 'Lahm',
        number: 21,
        positionTag: 'RWB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x3b271c,
        attributes: { pace: 1.03, shooting: 0.94, passing: 1.08, defending: 1.1, dribbling: 1.03 },
      },
      {
        name: 'Rodri',
        shortName: 'Rodri',
        number: 16,
        positionTag: 'CDM',
        role: 'CDM',
        hairstyle: 'fade',
        hairColor: 0x222222,
        attributes: { pace: 0.95, shooting: 1.03, passing: 1.1, defending: 1.1, dribbling: 1.02 },
      },
      {
        name: 'Diego Maradona',
        shortName: 'Maradona',
        number: 10,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'afro',
        hairColor: 0x181818,
        attributes: { pace: 1.07, shooting: 1.12, passing: 1.12, defending: 0.88, dribbling: 1.15 },
      },
      {
        name: 'Erling Haaland',
        shortName: 'Haaland',
        number: 9,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'topknot',
        hairColor: 0xb88c4a,
        attributes: { pace: 1.1, shooting: 1.15, passing: 0.97, defending: 0.89, dribbling: 1.03 },
      },
    ],
    bench: [
      {
        name: 'Didier Drogba',
        shortName: 'Drogba',
        number: 11,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'topknot',
        hairColor: 0x181818,
        attributes: { pace: 1.04, shooting: 1.13, passing: 0.98, defending: 0.91, dribbling: 1.02 },
      },
      {
        name: 'Lothar Matthäus',
        shortName: 'Matthäus',
        number: 10,
        positionTag: 'CDM',
        role: 'CDM',
        hairstyle: 'curtain',
        hairColor: 0x3b271c,
        attributes: { pace: 1.02, shooting: 1.1, passing: 1.08, defending: 1.08, dribbling: 1.03 },
      },
      {
        name: 'Gabriel Batistuta',
        shortName: 'Batigol',
        number: 9,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'curtain',
        hairColor: 0x3b271c,
        attributes: { pace: 1.03, shooting: 1.15, passing: 0.97, defending: 0.87, dribbling: 1.02 },
      },
      {
        name: 'Javier Zanetti',
        shortName: 'Zanetti',
        number: 4,
        positionTag: 'RWB',
        role: 'DEF',
        hairstyle: 'curtain',
        hairColor: 0x222222,
        attributes: { pace: 1.04, shooting: 0.92, passing: 1.04, defending: 1.1, dribbling: 1.04 },
      },
      {
        name: 'Phil Foden',
        shortName: 'Foden',
        number: 47,
        positionTag: 'CAM',
        role: 'CAM',
        hairstyle: 'fade',
        hairColor: 0xb88c4a,
        attributes: { pace: 1.05, shooting: 1.05, passing: 1.09, defending: 0.91, dribbling: 1.12 },
      },
    ],
  },

  box_to_box: {
    id: 'box_to_box',
    name: 'The Compact Box-to-Box Engine',
    shortCode: 'BOX',
    kitLabel: 'Crimson & Black',
    defaultFormation: '2-2-2',
    tacticalStyle: 'Gerrard & Bellingham drive non-stop behind Rooney & Kane.',
    kitColors: {
      primary: 0xb91c1c,
      trim: 0x111827,
      shorts: 0x111827,
      boot: 0xef4444,
      gkPrimary: 0x06b6d4,
      primaryHex: '#b91c1c',
      trimHex: '#111827',
    },
    players: [
      {
        name: 'Alisson Becker',
        shortName: 'Alisson',
        number: 1,
        positionTag: 'GK',
        role: 'GK',
        hairstyle: 'curtain',
        hairColor: 0x3b271c,
        attributes: { pace: 0.95, shooting: 0.9, passing: 1.04, defending: 1.1, dribbling: 0.93 },
      },
      {
        name: 'Rio Ferdinand',
        shortName: 'Ferdinand',
        number: 5,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.02, shooting: 0.9, passing: 1.01, defending: 1.11, dribbling: 0.97 },
      },
      {
        name: 'Thiago Silva',
        shortName: 'T. Silva',
        number: 6,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 0.98, shooting: 0.92, passing: 1.05, defending: 1.12, dribbling: 0.98 },
      },
      {
        name: 'Steven Gerrard',
        shortName: 'Gerrard',
        number: 8,
        positionTag: 'CM',
        role: 'MID',
        hairstyle: 'fade',
        hairColor: 0x2a1d17,
        attributes: { pace: 1.01, shooting: 1.12, passing: 1.1, defending: 1.03, dribbling: 1.02 },
      },
      {
        name: 'Jude Bellingham',
        shortName: 'Bellingham',
        number: 5,
        positionTag: 'CM',
        role: 'MID',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.04, shooting: 1.06, passing: 1.07, defending: 1.02, dribbling: 1.07 },
      },
      {
        name: 'Wayne Rooney',
        shortName: 'Rooney',
        number: 10,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x3b271c,
        attributes: { pace: 1.03, shooting: 1.12, passing: 1.05, defending: 0.94, dribbling: 1.05 },
      },
      {
        name: 'Harry Kane',
        shortName: 'Kane',
        number: 9,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'curtain',
        hairColor: 0xb88c4a,
        attributes: { pace: 0.98, shooting: 1.14, passing: 1.09, defending: 0.91, dribbling: 1.03 },
      },
    ],
    bench: [
      {
        name: 'Frank Lampard',
        shortName: 'Lampard',
        number: 8,
        positionTag: 'CM',
        role: 'MID',
        hairstyle: 'fade',
        hairColor: 0x3b271c,
        attributes: { pace: 0.98, shooting: 1.13, passing: 1.09, defending: 0.97, dribbling: 1.02 },
      },
      {
        name: 'Roy Keane',
        shortName: 'Keane',
        number: 16,
        positionTag: 'CDM',
        role: 'CDM',
        hairstyle: 'fade',
        hairColor: 0x222222,
        attributes: { pace: 0.97, shooting: 0.96, passing: 1.04, defending: 1.14, dribbling: 0.98 },
      },
      {
        name: 'Paul Scholes',
        shortName: 'Scholes',
        number: 18,
        positionTag: 'CM',
        role: 'MID',
        hairstyle: 'fade',
        hairColor: 0x9a4b25,
        attributes: { pace: 0.94, shooting: 1.11, passing: 1.14, defending: 0.95, dribbling: 1.06 },
      },
      {
        name: 'Ashley Cole',
        shortName: 'A. Cole',
        number: 3,
        positionTag: 'LB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.06, shooting: 0.9, passing: 1.02, defending: 1.1, dribbling: 1.01 },
      },
      {
        name: 'Alan Shearer',
        shortName: 'Shearer',
        number: 9,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0xb88c4a,
        attributes: { pace: 1.01, shooting: 1.14, passing: 0.99, defending: 0.89, dribbling: 1.0 },
      },
    ],
  },

  all_out_attack: {
    id: 'all_out_attack',
    name: 'The All-Out-Attack 4-2-4',
    shortCode: 'AOA',
    kitLabel: 'Orange & Black',
    defaultFormation: '2-0-4',
    tacticalStyle: 'Four forward icons: Robben, Cruyff, Neymar & Van Basten attack at once.',
    kitColors: {
      primary: 0xf97316,
      trim: 0x111827,
      shorts: 0x18181b,
      boot: 0xf97316,
      gkPrimary: 0xe879f9,
      primaryHex: '#f97316',
      trimHex: '#111827',
    },
    players: [
      {
        name: 'Lev Yashin',
        shortName: 'Yashin',
        number: 1,
        positionTag: 'GK',
        role: 'GK',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 0.95, shooting: 0.89, passing: 0.96, defending: 1.14, dribbling: 0.9 },
      },
      {
        name: 'Jaap Stam',
        shortName: 'Stam',
        number: 6,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 0.99, shooting: 0.92, passing: 0.96, defending: 1.13, dribbling: 0.92 },
      },
      {
        name: 'Kyle Walker',
        shortName: 'Walker',
        number: 2,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.13, shooting: 0.93, passing: 0.99, defending: 1.06, dribbling: 0.99 },
      },
      {
        name: 'Neymar Jr.',
        shortName: 'Neymar',
        number: 10,
        positionTag: 'LW',
        role: 'FWD',
        hairstyle: 'mohawk',
        hairColor: 0x222222,
        attributes: { pace: 1.09, shooting: 1.08, passing: 1.09, defending: 0.86, dribbling: 1.15 },
      },
      {
        name: 'Johan Cruyff',
        shortName: 'Cruyff',
        number: 14,
        positionTag: 'F9',
        role: 'FWD',
        hairstyle: 'curtain',
        hairColor: 0x3b271c,
        attributes: { pace: 1.06, shooting: 1.09, passing: 1.13, defending: 0.9, dribbling: 1.14 },
      },
      {
        name: 'Marco van Basten',
        shortName: 'Van Basten',
        number: 9,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'curtain',
        hairColor: 0x2a1d17,
        attributes: { pace: 1.04, shooting: 1.15, passing: 1.02, defending: 0.88, dribbling: 1.08 },
      },
      {
        name: 'Arjen Robben',
        shortName: 'Robben',
        number: 11,
        positionTag: 'RW',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x222222,
        attributes: { pace: 1.12, shooting: 1.11, passing: 1.02, defending: 0.87, dribbling: 1.11 },
      },
    ],
    bench: [
      {
        name: 'Ruud Gullit',
        shortName: 'Gullit',
        number: 10,
        positionTag: 'CAM',
        role: 'CAM',
        hairstyle: 'afro',
        hairColor: 0x181818,
        attributes: { pace: 1.07, shooting: 1.09, passing: 1.08, defending: 1.01, dribbling: 1.09 },
      },
      {
        name: 'Garrincha',
        shortName: 'Garrincha',
        number: 7,
        positionTag: 'RW',
        role: 'FWD',
        hairstyle: 'curtain',
        hairColor: 0x181818,
        attributes: { pace: 1.1, shooting: 1.07, passing: 1.06, defending: 0.86, dribbling: 1.15 },
      },
      {
        name: 'Eusébio',
        shortName: 'Eusébio',
        number: 13,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'fade',
        hairColor: 0x181818,
        attributes: { pace: 1.12, shooting: 1.14, passing: 1.01, defending: 0.88, dribbling: 1.09 },
      },
      {
        name: 'Ruud Krol',
        shortName: 'Krol',
        number: 5,
        positionTag: 'CB',
        role: 'DEF',
        hairstyle: 'curtain',
        hairColor: 0x3b271c,
        attributes: { pace: 0.99, shooting: 0.93, passing: 1.06, defending: 1.1, dribbling: 0.99 },
      },
      {
        name: 'Zlatan Ibrahimović',
        shortName: 'Zlatan',
        number: 11,
        positionTag: 'ST',
        role: 'FWD',
        hairstyle: 'topknot',
        hairColor: 0x222222,
        attributes: { pace: 1.01, shooting: 1.15, passing: 1.04, defending: 0.88, dribbling: 1.1 },
      },
    ],
  },
};

export function getContrastingOpponentId(homeId: ClubId): ClubId {
  const pairMap: Partial<Record<ClubId, ClubId>> = {
    galactico: 'joga_bonito',
    total_control: 'tiki_taka',
    joga_bonito: 'all_out_attack',
    tiki_taka: 'box_to_box',
    twin_press: 'galactico',
    box_to_box: 'twin_press',
    all_out_attack: 'total_control',
  };
  return pairMap[homeId] ?? 'joga_bonito';
}

const LEGEND_IMPACT_OVERRIDES: Record<string, Partial<import('./types').ImpactStats>> = {
  'Cristiano Ronaldo': { dominantFoot: 'Right', weakFoot: 4, jumping: 99, headingAccuracy: 98, finishing: 98, curve: 92, sprintSpeed: 96, strength: 88, heightMeters: 1.87 },
  'Lionel Messi': { dominantFoot: 'Left', weakFoot: 4, dribbling: 99, ballControl: 99, curve: 98, finishing: 98, agility: 99, balance: 98, heightMeters: 1.7 },
  'Roberto Carlos': { dominantFoot: 'Left', weakFoot: 2, curve: 99, crossing: 96, sprintSpeed: 98, strength: 89, longThrow: true, heightMeters: 1.68 },
  'Paolo Maldini': { dominantFoot: 'Left', weakFoot: 4, standTackle: 99, awareness: 98, jumping: 92, headingAccuracy: 93, strength: 90, heightMeters: 1.86 },
  'Cafu': { dominantFoot: 'Right', weakFoot: 3, crossing: 95, sprintSpeed: 95, longThrow: true, balance: 90 },
  'Luka Modrić': { dominantFoot: 'Right', weakFoot: 4, ballControl: 97, curve: 95, crossing: 94, balance: 95, agility: 94 },
  "N'Golo Kanté": { dominantFoot: 'Right', weakFoot: 3, standTackle: 97, awareness: 96, balance: 96, acceleration: 94, heightMeters: 1.68 },
  'Gianluigi Buffon': { dominantFoot: 'Right', weakFoot: 3, reflexes: 98, handling: 97, kicking: 86, jumping: 93, heightMeters: 1.92 },
  'Manuel Neuer': { dominantFoot: 'Right', weakFoot: 4, reflexes: 97, handling: 95, kicking: 97, awareness: 96, heightMeters: 1.93 },
  'Virgil van Dijk': { dominantFoot: 'Right', weakFoot: 3, strength: 97, jumping: 96, headingAccuracy: 95, standTackle: 97, heightMeters: 1.95 },
  'Franz Beckenbauer': { dominantFoot: 'Right', weakFoot: 4, ballControl: 95, awareness: 98, standTackle: 96, curve: 90, heightMeters: 1.81 },
  'Thierry Henry': { dominantFoot: 'Right', weakFoot: 4, sprintSpeed: 97, finishing: 96, curve: 94, agility: 93, heightMeters: 1.88 },
  'Ronaldo Nazário': { dominantFoot: 'Right', weakFoot: 5, sprintSpeed: 98, acceleration: 98, dribbling: 98, finishing: 98, strength: 89, heightMeters: 1.83 },
  'Zinedine Zidane': { dominantFoot: 'Right', weakFoot: 5, ballControl: 99, dribbling: 97, curve: 95, balance: 94, strength: 88, heightMeters: 1.85 },
  'Ronaldinho': { dominantFoot: 'Right', weakFoot: 4, dribbling: 99, agility: 99, curve: 97, ballControl: 99, balance: 95, heightMeters: 1.82 },
  'Kylian Mbappé': { dominantFoot: 'Right', weakFoot: 4, sprintSpeed: 99, acceleration: 99, dribbling: 95, finishing: 94, heightMeters: 1.78 },
  'Sergio Ramos': { dominantFoot: 'Right', weakFoot: 3, jumping: 97, headingAccuracy: 96, strength: 93, standTackle: 95, longThrow: true, heightMeters: 1.84 },
  'Iker Casillas': { dominantFoot: 'Left', weakFoot: 3, reflexes: 99, handling: 94, kicking: 87, jumping: 94, heightMeters: 1.85 },
  'Ederson': { dominantFoot: 'Left', weakFoot: 3, reflexes: 92, handling: 90, kicking: 99, heightMeters: 1.88 },
  'Pelé': { dominantFoot: 'Right', weakFoot: 5, dribbling: 98, finishing: 98, jumping: 96, headingAccuracy: 95, agility: 98, balance: 97, heightMeters: 1.73 },
  'Kevin De Bruyne': { dominantFoot: 'Right', weakFoot: 5, crossing: 99, curve: 97, finishing: 92, ballControl: 94, heightMeters: 1.81 },
  'Xavi Hernández': { dominantFoot: 'Right', weakFoot: 4, ballControl: 98, awareness: 98, balance: 95, curve: 92, heightMeters: 1.7 },
  'Andrés Iniesta': { dominantFoot: 'Right', weakFoot: 4, dribbling: 98, ballControl: 98, agility: 97, balance: 96, heightMeters: 1.71 },
  'Diego Maradona': { dominantFoot: 'Left', weakFoot: 3, dribbling: 99, ballControl: 99, agility: 99, balance: 99, curve: 97, heightMeters: 1.65 },
  'Erling Haaland': { dominantFoot: 'Left', weakFoot: 3, strength: 97, sprintSpeed: 96, jumping: 95, headingAccuracy: 94, finishing: 98, heightMeters: 1.95 },
  'Marcelo': { dominantFoot: 'Left', weakFoot: 4, dribbling: 95, crossing: 94, curve: 93, longThrow: true, heightMeters: 1.74 },
  'Peter Schmeichel': { dominantFoot: 'Right', weakFoot: 3, reflexes: 97, handling: 96, kicking: 93, strength: 94, heightMeters: 1.93 },
  'Alisson Becker': { dominantFoot: 'Right', weakFoot: 3, reflexes: 96, handling: 96, kicking: 94, heightMeters: 1.93 },
  'Steven Gerrard': { dominantFoot: 'Right', weakFoot: 4, finishing: 94, curve: 94, crossing: 95, strength: 90, longThrow: true, heightMeters: 1.83 },
  'Harry Kane': { dominantFoot: 'Right', weakFoot: 5, finishing: 98, headingAccuracy: 95, strength: 91, curve: 91, heightMeters: 1.88 },
  'Lev Yashin': { dominantFoot: 'Right', weakFoot: 3, reflexes: 99, handling: 98, jumping: 96, kicking: 90, heightMeters: 1.89 },
  'Jaap Stam': { dominantFoot: 'Right', weakFoot: 3, strength: 98, jumping: 93, standTackle: 96, headingAccuracy: 93, heightMeters: 1.91 },
  'Kyle Walker': { dominantFoot: 'Right', weakFoot: 3, sprintSpeed: 98, strength: 90, longThrow: true, heightMeters: 1.83 },
  'Neymar Jr.': { dominantFoot: 'Right', weakFoot: 5, dribbling: 99, agility: 99, curve: 96, ballControl: 98, heightMeters: 1.75 },
  'Johan Cruyff': { dominantFoot: 'Right', weakFoot: 5, dribbling: 98, agility: 98, ballControl: 98, curve: 94, heightMeters: 1.8 },
  'Marco van Basten': { dominantFoot: 'Right', weakFoot: 4, finishing: 99, headingAccuracy: 97, jumping: 94, heightMeters: 1.88 },
  'Arjen Robben': { dominantFoot: 'Left', weakFoot: 2, sprintSpeed: 97, curve: 98, dribbling: 96, finishing: 94, heightMeters: 1.8 },
  'Gareth Bale': { dominantFoot: 'Left', weakFoot: 3, sprintSpeed: 98, curve: 95, jumping: 94, longThrow: true, heightMeters: 1.85 },
  'Mohamed Salah': { dominantFoot: 'Left', weakFoot: 3, sprintSpeed: 96, curve: 95, finishing: 95, agility: 95, heightMeters: 1.75 },
  'Didier Drogba': { dominantFoot: 'Right', weakFoot: 4, strength: 98, jumping: 96, headingAccuracy: 97, finishing: 95, heightMeters: 1.89 },
  'Zlatan Ibrahimović': { dominantFoot: 'Right', weakFoot: 4, strength: 97, jumping: 93, finishing: 96, heightMeters: 1.95 },
};

const toStat = (v: number): number => Math.round(Math.min(99, Math.max(55, 62 + (v - 0.85) * 118)));

export function resolveImpactStats(spec: import('./types').ClubPlayerSpec): import('./types').ImpactStats {
  const a = spec.attributes;
  const isGK = spec.role === 'GK';
  const isDEF = spec.role === 'DEF' || spec.role === 'CDM';
  const isFWD = spec.role === 'FWD';

  const base: import('./types').ImpactStats = {
    sprintSpeed: toStat(a.pace),
    acceleration: toStat(a.pace * 0.99),
    dribbling: toStat(a.dribbling),
    ballControl: toStat((a.dribbling + a.passing) * 0.5),
    curve: toStat((a.passing + a.shooting) * 0.5),
    crossing: toStat(a.passing),
    finishing: toStat(a.shooting),
    weakFoot: a.shooting >= 1.12 || a.passing >= 1.13 ? 4 : 3,
    dominantFoot: 'Right',
    standTackle: toStat(a.defending),
    strength: isDEF ? toStat(a.defending * 0.98) : isFWD ? toStat((a.shooting + a.pace) * 0.48) : toStat(a.defending * 0.92),
    balance: toStat(a.dribbling * 0.98),
    jumping: isGK ? 90 : isDEF ? toStat(a.defending * 0.96) : toStat((a.pace + a.shooting) * 0.49),
    headingAccuracy: isDEF ? toStat(a.defending * 0.95) : toStat(a.shooting * 0.94),
    reflexes: isGK ? toStat(a.defending * 1.03) : 60,
    handling: isGK ? toStat(a.defending * 1.01) : 58,
    kicking: isGK ? toStat(a.passing * 1.01) : toStat(a.shooting),
    agility: toStat((a.dribbling + a.pace) * 0.5),
    awareness: toStat((a.defending + a.passing) * 0.5),
    heightMeters: isGK ? 1.9 : isDEF ? 1.85 : 1.79,
    longThrow: spec.positionTag === 'LWB' || spec.positionTag === 'RWB' || spec.positionTag === 'LB' || spec.positionTag === 'RB',
  };

  return {
    ...base,
    ...(LEGEND_IMPACT_OVERRIDES[spec.name] ?? {}),
    ...(spec.impact ?? {}),
  };
}

const CUSTOM_SQUADS_STORAGE_KEY = 'stickman_goal_rush_custom_squads_v1';

export function loadCustomClubs(): ClubDefinition[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_SQUADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c): c is ClubDefinition => Boolean(c && typeof c.id === 'string' && Array.isArray(c.players) && c.players.length === 7))
      .map((c) => ({ ...c, isCustom: true }));
  } catch {
    return [];
  }
}

export function saveCustomClub(club: ClubDefinition): ClubDefinition[] {
  const existing = loadCustomClubs().filter((c) => c.id !== club.id);
  const next: ClubDefinition[] = [{ ...club, isCustom: true }, ...existing];
  try {
    window.localStorage.setItem(CUSTOM_SQUADS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors cleanly
  }
  return next;
}

export function deleteCustomClub(id: ClubId): ClubDefinition[] {
  const next = loadCustomClubs().filter((c) => c.id !== id);
  try {
    window.localStorage.setItem(CUSTOM_SQUADS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors cleanly
  }
  return next;
}

export function getAllClubs(): ClubDefinition[] {
  const presets = CLUB_ORDER.map((id) => LEGENDARY_CLUBS[id]);
  const customs = loadCustomClubs();
  return [...presets, ...customs];
}

export function getClubById(id: ClubId): ClubDefinition {
  if (id in LEGENDARY_CLUBS) {
    return LEGENDARY_CLUBS[id as PresetClubId];
  }
  const found = loadCustomClubs().find((c) => c.id === id);
  if (found) return found;
  return LEGENDARY_CLUBS.galactico;
}

export interface DraftLegendEntry {
  spec: ClubPlayerSpec;
  originClubId: PresetClubId;
  originClubCode: string;
  isStarter: boolean;
}

let _cachedLegendPool: DraftLegendEntry[] | null = null;

/**
 * Returns the complete unique Legend Draft Pool (all 49 starters across Squads 1–7 first,
 * followed by unique bench legends) for the Custom Team Builder.
 */
export function getAllLegendPool(): DraftLegendEntry[] {
  if (_cachedLegendPool) return _cachedLegendPool;
  const seen = new Set<string>();
  const entries: DraftLegendEntry[] = [];

  for (const clubId of CLUB_ORDER) {
    const club = LEGENDARY_CLUBS[clubId];
    for (const p of club.players) {
      if (seen.has(p.name)) continue;
      seen.add(p.name);
      entries.push({
        spec: { ...p, attributes: { ...p.attributes } },
        originClubId: clubId,
        originClubCode: club.shortCode,
        isStarter: true,
      });
    }
  }

  for (const clubId of CLUB_ORDER) {
    const club = LEGENDARY_CLUBS[clubId];
    for (const p of club.bench) {
      if (seen.has(p.name)) continue;
      seen.add(p.name);
      entries.push({
        spec: { ...p, attributes: { ...p.attributes } },
        originClubId: clubId,
        originClubCode: club.shortCode,
        isStarter: false,
      });
    }
  }

  _cachedLegendPool = entries;
  return entries;
}


