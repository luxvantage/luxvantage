import type { Rng } from './rng';

export const FIRST_NAMES = [
  'Aaron', 'Abel', 'Adam', 'Adrian', 'Alfie', 'Ali', 'Amir', 'Andre', 'Angus', 'Anton', 'Archie', 'Arlo', 'Arthur',
  'Ash', 'Barney', 'Ben', 'Billy', 'Blake', 'Bobby', 'Brandon', 'Callum', 'Cameron', 'Carlos', 'Casey', 'Charlie',
  'Ciaran', 'Cole', 'Connor', 'Corey', 'Craig', 'Dale', 'Dan', 'Danny', 'Darius', 'Dean', 'Declan', 'Dominic',
  'Dylan', 'Eddie', 'Elias', 'Elliot', 'Emeka', 'Emil', 'Ethan', 'Ewan', 'Felix', 'Finn', 'Frankie', 'Fraser',
  'Gabriel', 'Gareth', 'George', 'Gio', 'Grant', 'Hamza', 'Harley', 'Harry', 'Harvey', 'Hugo', 'Ibrahim', 'Isaac',
  'Ivan', 'Jack', 'Jacob', 'Jaden', 'Jake', 'Jamal', 'James', 'Jamie', 'Jarrod', 'Jay', 'Joe', 'Joel', 'Jonah',
  'Jordan', 'Josh', 'Jude', 'Kai', 'Kane', 'Karim', 'Keegan', 'Kemal', 'Kieran', 'Kofi', 'Kyle', 'Leo', 'Leon',
  'Lewis', 'Liam', 'Logan', 'Louis', 'Luca', 'Lucas', 'Luke', 'Malik', 'Marco', 'Marcus', 'Mason', 'Mateo',
  'Matt', 'Max', 'Mikel', 'Milo', 'Mo', 'Nathan', 'Ned', 'Nico', 'Noah', 'Oisin', 'Ollie', 'Omar', 'Oscar',
  'Owen', 'Pablo', 'Patrick', 'Paul', 'Pedro', 'Rafael', 'Reece', 'Rhys', 'Rico', 'Riley', 'Rob', 'Rory',
  'Ross', 'Ruben', 'Ryan', 'Sam', 'Samir', 'Scott', 'Sean', 'Seb', 'Sid', 'Stefan', 'Theo', 'Tom', 'Tommy',
  'Tariq', 'Tobias', 'Toby', 'Tyler', 'Viktor', 'Wes', 'Will', 'Xavier', 'Yusuf', 'Zach', 'Zane', 'Zeki',
];

export const LAST_NAMES = [
  'Abbott', 'Adeyemi', 'Ainsley', 'Alder', 'Ambrose', 'Archer', 'Ashdown', 'Atwell', 'Bakare', 'Balogun', 'Barlow',
  'Barrow', 'Beckett', 'Bellamy', 'Benson', 'Birch', 'Blackwood', 'Bramley', 'Brennan', 'Brooks', 'Buckley', 'Burrows',
  'Byrne', 'Calloway', 'Carver', 'Castell', 'Chadwick', 'Clarke', 'Coates', 'Colville', 'Conway', 'Cordell', 'Crane',
  'Crowther', 'Dalton', 'Danso', 'Darby', 'Delaney', 'Denholm', 'Diallo', 'Doyle', 'Draper', 'Duffy', 'Dunmore',
  'Eastwood', 'Ellery', 'Ellison', 'Emery', 'Esposito', 'Fairbank', 'Farrell', 'Fenwick', 'Ferreira', 'Finch',
  'Fletcher', 'Ford', 'Foyle', 'Garrick', 'Gascoigne', 'Gibbons', 'Goddard', 'Gorman', 'Greaves', 'Gunn', 'Hadley',
  'Halloran', 'Hargreave', 'Harlow', 'Hartley', 'Hawkins', 'Hayward', 'Healy', 'Heaton', 'Hendry', 'Hollis', 'Holt',
  'Horsfall', 'Hurst', 'Ingram', 'Iqbal', 'Ives', 'Jarvis', 'Jennings', 'Kamara', 'Keane', 'Kendrick', 'Kerr',
  'Kinsella', 'Kowalski', 'Lacey', 'Lambert', 'Langford', 'Larkin', 'Lawton', 'Leach', 'Lindqvist', 'Lowry', 'Lynch',
  'Mabbutt', 'Madden', 'Maguire', 'Mahoney', 'Marsh', 'Mbeki', 'McAllister', 'McCann', 'McGowan', 'Mendes', 'Mercer',
  'Merritt', 'Moreau', 'Morrow', 'Mulligan', 'Musa', 'Nash', 'Navarro', 'Nkemelu', 'Norris', 'Nowak', 'Oakley',
  "O'Brien", 'Odell', 'Okafor', 'Okoro', 'Osei', 'Oxley', 'Palmer', 'Parkin', 'Pearce', 'Pemberton', 'Petrov',
  'Pike', 'Platt', 'Quayle', 'Quinn', 'Radford', 'Ramsay', 'Rawlings', 'Reyes', 'Ridley', 'Rook', 'Rowntree',
  'Russo', 'Salter', 'Santos', 'Sawyer', 'Selby', 'Shaw', 'Shelton', 'Silva', 'Slater', 'Sowerby', 'Stanton',
  'Sterling', 'Stokes', 'Sutcliffe', 'Swann', 'Tanner', 'Teague', 'Thorne', 'Tierney', 'Toure', 'Trent', 'Tully',
  'Underwood', 'Vance', 'Varga', 'Vaughan', 'Voss', 'Wade', 'Walcott', 'Walsh', 'Warburton', 'Webb', 'Wheeler',
  'Whitlock', 'Wilde', 'Winter', 'Woodley', 'Wren', 'Yates', 'Yeboah', 'Young', 'Zielinski',
];

const TOWN_PREFIX = [
  'Ald', 'Ash', 'Brack', 'Bram', 'Cran', 'Cald', 'Dorn', 'Dun', 'Elm', 'Fen', 'Garth', 'Gled', 'Hal', 'Hart', 'Ivel',
  'Kest', 'Kirk', 'Lynd', 'Lang', 'Marl', 'Mor', 'Nett', 'Orm', 'Pell', 'Quar', 'Rook', 'Raven', 'Sel', 'Stan',
  'Tarn', 'Thorn', 'Ux', 'Vell', 'Wren', 'Whin', 'Yarn', 'Zell', 'Brim', 'Cobb', 'Dray', 'Embs', 'Frith', 'Grise',
  'Holm', 'Ingle', 'Jesm', 'Kell', 'Lox', 'Mel', 'Nor', 'Ock', 'Pend', 'Rad', 'Sax', 'Tull', 'Wix', 'Black', 'Red',
  'Green', 'East', 'West', 'North', 'Glen', 'Oak', 'Mill', 'Fair', 'Hollow', 'Harrow', 'Wolver', 'Cinder',
];
const TOWN_SUFFIX = [
  'mere', 'holt', 'wick', 'by', 'stow', 'combe', 'ley', 'ford', 'bury', 'ham', 'ton', 'field', 'gate', 'haven',
  'bridge', 'moor', 'dale', 'thorpe', 'well', 'marsh', 'brook', 'cliffe', 'hurst', 'worth', 'mouth', 'stead',
  'wold', 'fell', 'shaw', 'den',
];
const CLUB_SUFFIX = [
  'United', 'City', 'Town', 'Rovers', 'Athletic', 'Wanderers', 'Albion', 'County', 'FC', 'Rangers', 'Borough',
  'Harriers', 'Dynamo', 'Sporting', 'Celtic', 'Victoria', 'Swifts', 'Corinthians', 'Park', 'Saints',
];
const NICKNAMES = [
  'The Blues', 'The Reds', 'The Magpies', 'The Foxes', 'The Hornets', 'The Robins', 'The Owls', 'The Larks', 'The Stags',
  'The Badgers', 'The Millers', 'The Mariners', 'The Shrimpers', 'The Cobblers', 'The Glovers', 'The Iron', 'The Kestrels',
  'The Herons', 'The Otters', 'The Bargemen', 'The Weavers', 'The Potters', 'The Quarrymen', 'The Lions', 'The Wolves',
  'The Ravens', 'The Wrens', 'The Hatters', 'The Boatmen', 'The Hoops', 'The Valiants', 'The Saints', 'The Pilgrims',
];
const STADIUM_WORDS = ['Park', 'Road', 'Lane', 'Ground', 'Meadow', 'Stadium', 'Arena', 'Field', 'Common', 'Green'];
const STADIUM_PREFIX = ['Victoria', 'Station', 'Mill', 'Church', 'Castle', 'Abbey', 'Kings', 'Queens', 'Market', 'Bridge', 'Brewery', 'Foundry', 'Canal', 'Riverside', 'Hill', 'Chapel', 'Priory', 'Colliery', 'Harbour', 'Elm'];

// Real towns / clubs we never want to generate by accident.
const BLOCKLIST = new Set([
  'Ashford', 'Ashton', 'Selby', 'Marlow', 'Stanton', 'Eastham', 'Westham', 'West Ham', 'Fairford', 'Oakham',
  'Millwall', 'Harrow', 'Wolverhampton', 'Blackburn', 'Blackpool', 'Northampton', 'Norwich', 'Redhill', 'Greenwich',
  'Glenrothes', 'Halton', 'Hartlepool', 'Kirkby', 'Langley', 'Morley', 'Melton', 'Norton', 'Radford', 'Saxby',
  'Stanley', 'Thornbury', 'Thornton', 'Westbury', 'Eastbury', 'Northwich', 'Oakley', 'Millford', 'Milford', 'Fairfield',
  'Greenford', 'Redditch', 'Northfield', 'Westfield', 'Eastleigh', 'Westley', 'Ashby', 'Kirkham', 'Dunstable', 'Holmfirth',
  'Melbury', 'Norbury', 'Redbridge', 'Blackheath', 'Eastwood', 'Glenfield', 'Raventhorpe', 'Brimley', 'Bramley', 'Holmwood',
  'Hartley', 'Halford', 'Elmbridge', 'Morden', 'Cranford', 'Dunmow', 'Harrowgate', 'Woolwich', 'Norham', 'Radstock',
  'Brackley', 'Mortimer', 'Kirkbymoorside', 'Ravenstone', 'Thornaby', 'Wolverton', 'Westhaven', 'Newhaven', 'Fenwick',
  'Hartford', 'Stanford', 'Stamford', 'Bradford', 'Thorne', 'Westbridge', 'Northam', 'Eastbourne', 'Melbourne',
]);

export function townName(rng: Rng, used: Set<string>): string {
  for (let i = 0; i < 500; i++) {
    const n = rng.pick(TOWN_PREFIX) + rng.pick(TOWN_SUFFIX);
    // avoid double letters like "Holllow" and awkward triples
    if (/(.)\1\1/.test(n)) continue;
    if (BLOCKLIST.has(n) || used.has(n)) continue;
    used.add(n);
    return n;
  }
  const n = `Newtown ${used.size}`;
  used.add(n);
  return n;
}

export function clubSuffix(rng: Rng): string {
  return rng.pick(CLUB_SUFFIX);
}

export function nickname(rng: Rng): string {
  return rng.pick(NICKNAMES);
}

export function stadiumName(rng: Rng, town: string): string {
  const r = rng.next();
  if (r < 0.4) return `${town} ${rng.pick(STADIUM_WORDS)}`;
  return `${rng.pick(STADIUM_PREFIX)} ${rng.pick(STADIUM_WORDS)}`;
}

export function personName(rng: Rng): { first: string; last: string } {
  return { first: rng.pick(FIRST_NAMES), last: rng.pick(LAST_NAMES) };
}
