import type { StationSpec } from './observer-types';
import { hashSeed, makeRng } from './rng';

export type Region = 'NE' | 'MA' | 'SO' | 'MW' | 'PL' | 'SW' | 'MT' | 'PC';
export interface CountingProfile {
  first: number; bulk: number; tail: number; earlyShare: number; lateShare: number; mailFirstProb: number;
}
export interface StateInfo {
  abbr: string; name: string; ev: number; house: number; turnout: number; lean: number;
  close: number; region: Region; count: CountingProfile; central?: boolean;
}

const raw: [string,string,number,number,number,number,number,Region,number,number,number,number,number,number,boolean?][] = [
['AL','Alabama',9,7,2265,-30,20,'SO',20,145,2500,.32,.03,.8],['AK','Alaska',3,1,340,-13,24,'MT',60,360,20000,.35,.22,.5],['AZ','Arizona',11,9,3390,-5.5,21,'SW',55,2400,12000,.8,.28,.7,true],['AR','Arkansas',6,4,1170,-31,20.5,'SO',18,125,2100,.3,.03,.9],
['CA','California',54,52,15860,20,23,'PC',50,3600,28000,.85,.3,.85],['CO','Colorado',10,8,3190,11,21,'MT',35,360,4000,.92,.08,.9],['CT','Connecticut',7,5,1760,14,20,'NE',35,190,2200,.42,.04,.55],['DE','Delaware',3,1,520,15,20,'MA',30,180,1800,.45,.04,.6],
['DC','District of Columbia',3,0,325,83,20,'MA',20,120,1000,.5,.03,.8],['FL','Florida',30,28,11000,-13,19,'SO',8,140,2000,.6,.02,.97],['GA','Georgia',16,14,5300,-2,19,'SO',12,300,4000,.5,.02,.8,true],['HI','Hawaii',4,2,515,25,24,'PC',45,220,2600,.82,.14,.8],
['ID','Idaho',4,2,905,-36,22,'MT',18,110,1800,.3,.03,.9],['IL','Illinois',19,17,5720,11,20,'MW',35,330,8000,.45,.12,.5],['IN','Indiana',11,9,2930,-19,18, 'MW',15,110,1600,.3,.03,.9],['IA','Iowa',6,4,1700,-13,21,'PL',20,130,2000,.35,.03,.85],
['KS','Kansas',6,4,1330,-16,21,'PL',18,125,1900,.32,.03,.9],['KY','Kentucky',8,6,2070,-30,18,'SO',15,105,1600,.3,.03,.9],['LA','Louisiana',8,6,2010,-22,21,'SO',22,180,2800,.4,.04,.8],['ME','Maine',4,2,825,7,20,'NE',40,260,3000,.35,.05,.45],
['MD','Maryland',10,8,3040,29,20,'MA',40,700,7000,.5,.1,.4],['MA','Massachusetts',11,9,3470,25,20,'NE',35,220,2500,.42,.05,.55],['MI','Michigan',15,13,5670,-1.4,20,'MW',45,480,4000,.45,.03,.4,true],['MN','Minnesota',10,8,3250,4,21,'MW',30,280,2500,.4,.03,.8],
['MS','Mississippi',6,4,1230,-21,19,'SO',18,120,1800,.32,.03,.85],['MO','Missouri',10,8,3000,-18,20,'MW',20,140,2200,.32,.03,.85],['MT','Montana',4,2,600,-20,22,'MT',20,125,2100,.3,.03,.9],['NE','Nebraska',5,3,960,-20,21,'PL',18,130,1900,.34,.03,.9],
['NV','Nevada',6,4,1480,-3,22,'SW',45,1700,10000,.7,.22,.8,true],['NH','New Hampshire',4,2,830,3,20,'NE',30,200,2300,.38,.04,.55],['NJ','New Jersey',14,12,4290,6,20,'MA',35,400,5000,.5,.1,.5],['NM','New Mexico',5,3,920,6,21,'SW',40,250,5000,.6,.05,.9],
['NY','New York',28,26,8200,13,21,'NE',40,250,7000,.35,.08,.6],['NC','North Carolina',16,14,5700,-3,19,'SO',20,200,4000,.5,.04,.95],['ND','North Dakota',3,1,420,-36,21,'PL',15,100,1600,.3,.03,.9],['OH','Ohio',17,15,5770,-11,19.5,'MW',25,210,3000,.3,.02,.9],
['OK','Oklahoma',7,5,1570,-34,20,'PL',18,120,1900,.3,.03,.9],['OR','Oregon',8,6,2430,14,23,'PC',30,1800,12000,.93,.2,.9],['PA','Pennsylvania',19,17,7060,-1.7,20,'MA',40,560,4500,.3,.07,.1,true],['RI','Rhode Island',4,2,500,14,20,'NE',30,170,2000,.42,.04,.55],
['SC','South Carolina',9,7,2550,-18,19,'SO',17,125,1900,.32,.03,.9],['SD','South Dakota',3,1,430,-29,21,'PL',16,110,1700,.3,.03,.9],['TN','Tennessee',11,9,3060,-30,20,'SO',18,125,1900,.32,.03,.9],['TX','Texas',40,38,11390,-14,20,'SW',25,270,2500,.55,.02,.95],
['UT','Utah',6,4,1500,-21,22,'MT',40,1800,14000,.88,.22,.85],['VT','Vermont',3,1,370,32,19,'NE',30,180,2200,.45,.04,.6],['VA','Virginia',13,11,4490,6,19,'SO',12,240,3000,.4,.03,.35],['WA','Washington',12,10,4050,18,23,'PC',30,2400,12000,.93,.3,.9],
['WV','West Virginia',4,2,760,-42,19.5,'SO',16,110,1700,.3,.03,.9],['WI','Wisconsin',10,8,3420,-.9,21,'MW',50,540,3000,.38,.02,.1,true],['WY','Wyoming',3,1,280,-46,21,'MT',18,115,1900,.3,.03,.9],
];

export const STATES: StateInfo[] = raw.map(([abbr,name,ev,house,turnout,lean,close,region,first,bulk,tail,earlyShare,lateShare,mailFirstProb,central]) => ({
  abbr,name,ev,house,turnout,lean,close,region,count:{first,bulk,tail,earlyShare,lateShare,mailFirstProb},...(central ? {central:true}:{}),
}));
export const STATE_BY_ABBR = Object.fromEntries(STATES.map(s => [s.abbr,s])) as Record<string,StateInfo>;
export const REGIONS: Region[] = ['NE','MA','SO','MW','PL','SW','MT','PC'];

export const FIRST_NAMES = `Aaliyah Aarav Abigail Ada Adeline Aisha Alana Alessia Alex Amara Amari Amelia Amir Ana Anaya Andre Andres Anika Annika Anthony Aria Arianna Arthur Asher Athena Audrey August Aurora Ava Avery Axel Ayana Bailey Barrett Beau Benjamin Bennett Bianca Blake Bodhi Brandon Brianna Bridget Brooks Caleb Callum Cameron Camila Carlos Carmen Carolina Carter Casey Cassandra Catalina Cecilia Celeste Cesar Charles Charlotte Chloe Christian Clara Cora Cristian Cruz Dakota Daniel Daniela Dante Darius David Delaney Diego Dominic Dylan Eden Elena Elias Elijah Elise Eliza Elliot Emilia Emilio Erin Esme Ethan Eva Evelyn Ezra Faith Fatima Felicity Felix Fernando Finn Frances Gabriela Gabriel Gael Gemma Genevieve George Gianna Giselle Gloria Grace Graham Guadalupe Harper Hazel Hector Henry Hope Hudson Hugo Imani Iris Isabel Isaiah Isla Ivan Jackson Jacob Jaden Jaime James Jasmine Javier Jayden Jeremiah Joaquin Jordan Joseph Joshua Josue Julia Julian Juliana Justice Kai Kamila Karen Karina Katherine Kehlani Kennedy Kiana Kiara Kimberly Kingston Kira Kyle Laila Lana Laura Layla Leila Leo Leonardo Levi Lia Liliana Lily Logan Lorenzo Luca Luis Luna Lydia Lyla Madison Maeve Manuel Mara Mariah Mateo Matias Maya Melanie Micah Mila Miles Mira Nadia Naomi Natalia Nathan Nevaeh Nicholas Nina Noemi Nolan Nora Oakley Olivia Omar Orlando Oscar Owen Pablo Paige Paloma Parker Penelope Peter Phoebe Rafael Raquel Raya Rebecca Ricardo Riley River Rowan Ruby Ryan Sabrina Sage Samuel Santiago Sara Savannah Sebastian Selena Serena Sergio Shiloh Sofia Solomon Stella Summer Sylvia Talia Tamara Tanner Tatiana Taylor Teagan Theodore Thiago Thomas Tobias Tristan Valentina Valeria Vanessa Vera Vicente Victoria Violet Vivian Wesley William Willow Xavier Ximena Yara Yusuf Zoe` .split(/\s+/);
export const LAST_NAMES = `Abarca Abbott Abrams Acosta Adair Aguilar Ahmed Albright Ali Allen Alvarez Amador Amaya Anderson Andrews Aquino Aragon Archer Arias Armstrong Arroyo Ashford Atkinson Austin Avila Ayala Bailey Baker Baldwin Banks Barajas Barber Barron Barton Bates Baxter Beasley Beck Bell Benitez Bennett Benson Berry Bishop Blackburn Blake Bolton Bond Boone Bowman Boyle Bradford Brady Branch Brewer Briggs Brooks Brown Bryant Buckley Bullock Burgess Burke Burnett Burton Cabrera Calderon Caldwell Campos Cannon Carr Carroll Carson Carter Casey Castillo Castro Cervantes Chambers Chapman Chavez Chen Christensen Clarke Clayton Clements Cline Cohen Coleman Collins Compton Contreras Conway Cook Cooper Correa Cortes Costa Cote Cowan Craig Crawford Cruz Cuevas Cunningham Curtis Daniels Davenport Davidson Davis Dawson Decker Delgado Dennis Diaz Dickerson Dorsey Douglas Drake Duarte Dudley Duncan Dunn Duran Eaton Edwards Elliott Ellis Emerson Espinoza Estes Evans Everett Fajardo Farrell Ferguson Fernandez Fields Fisher Flores Foley Forbes Foster Fowler Fox Franco Francis Franklin Freeman Fuentes Gaines Gallagher Garcia Gardner Garner Garza Gates Gay Gilbert Gill Gillespie Gomez Gonzales Gonzalez Goodwin Gordon Graham Grant Graves Gray Green Greene Griffin Guerra Guerrero Gutierrez Guzman Hahn Hale Hall Hampton Hansen Hardy Harris Harrison Hart Harvey Hatfield Hawkins Hayes Henderson Hernandez Herrera Hester Hicks Hill Hines Hoffman Hogan Holland Holmes Holt Hopkins Horne Howard Huerta Huff Hughes Ibarra Ingram Irwin Jackson Jacobs James Jarvis Jenkins Jimenez Johns Johnson Johnston Jones Jordan Juarez Kane Keller Kelley Kemp Kennedy Kent Kim King Kirkland Knox Kramer Lambert Lancaster Lane Langley Lara Larson Lawson Leach Leal Leary Lee Leon Lester Levine Lewis Lim Lindsey Little Livingston Logan Long Lopez Love Lowe Lozano Lucero Luna Lyons Macias Maddox Maldonado Mann Manning Marquez Marshall Martin Martinez Mason Matthews Mays McBride McCarthy McClain McConnell McCormick McCoy McDaniel McDonald McGee McKenzie McKinney McLaughlin McLeod Medina Mejia Melendez Mendez Mendoza Mercer Merrill Meyers Miles Miller Mills Miranda Mitchell Molina Monroe Montoya Moore Moran Moreno Morgan Morris Morrison Morrow Morton Moya Mueller Munoz Murphy Murray Nash Navarro Neal Nelson Newman Newton Nichols Nielsen Nixon Nolan Norris Norton Ochoa Oliver Olsen Orozco Ortega Ortiz Osborn Owen Pace Pacheco Padilla Page Palmer Park Parker Parks Parsons Patel Patton Paul Payne Pearson Pena Perkins Perry Peters Phelps Pierce Pitts Pollard Porter Potts Powell Powers Pratt Price Quinn Ramirez Ramos Rangel Rasmussen Ray Reed Reeves Reyes Rhodes Rice Rios Rivas Rivera Roach Robbins Roberson Rodriguez Rogers Rojas Roman Romero Rosales Rosas Rowe Ruiz Salas Salazar Salgado Sanchez Sanders Sandoval Santana Santiago Saunders Savage Sawyer Schaefer Schneider Schultz Scott Sharp Shelton Shepard Silva Simmons Simon Simpson Singh Skinner Smith Snow Solis Soto Sparks Spencer Stafford Stanley Steele Stephens Stevenson Stewart Stone Suarez Sullivan Summers Sutton Swanson Tanner Tapia Tate Taylor Terrell Thomas Thompson Thornton Torres Townsend Tran Travis Trevino Tucker Turner Tyler Underwood Valdez Vance Vargas Vaughan Vega Velasquez Velazquez Velez Vernon Villarreal Vincent Wade Wagner Walker Wall Wallace Walton Ward Warner Warren Washington Watkins Watson Weaver Webb Weber Welch Wells West Wheeler White Wilcox Williams Williamson Wilson Wise Wolfe Wong Wood Woods Wright Wyatt Yates York Zamora Zamudio Zuniga`.split(/\s+/);
export const POLLSTERS = ['Atlas Opinion','Civic Pulse','Common Ground Research','Beacon Analytics','Fieldstone Polling','Northstar Insights','Meridian Strategies','Harborlight Research','Juniper Public Opinion','Keystone Survey Group','Redwood Data','Summit Polling'];
export const NETWORKS = ['Beacon News','Meridian Network','Liberty Net','Civic Channel','Northstar News','The National Desk'];
export const STATIONS: StationSpec[] = [
  { name: 'Kestrel Public Media', color: '#245B73', accent: '#E6A84A' },
  { name: 'Juniper Valley TV', color: '#315E4B', accent: '#D7B96D' },
  { name: 'Cinderblock News', color: '#713D37', accent: '#E0A173' },
  { name: 'Blue Lantern Network', color: '#31508A', accent: '#F0C75E' },
  { name: 'Prairie Signal', color: '#657443', accent: '#D8A15B' },
  { name: 'Copperline Broadcasting', color: '#884E37', accent: '#E8C58B' },
  { name: 'Cloudbreak Channel', color: '#436D81', accent: '#D3E0D4' },
  { name: 'Morrow Point News', color: '#51466E', accent: '#D39A68' },
  { name: 'Redwood County Desk', color: '#6B3F42', accent: '#D5B66A' },
  { name: 'Harborlight Television', color: '#2D6370', accent: '#E7B35E' },
  { name: 'Westward Public News', color: '#755A36', accent: '#E5D3A3' },
  { name: 'Glasswing TV', color: '#3E5D62', accent: '#C5D8C5' },
  { name: 'Commonwell Channel', color: '#4C587D', accent: '#D8A56D' },
  { name: 'Silver Basin Media', color: '#53636C', accent: '#D9C17B' },
  { name: 'Daymark Newsroom', color: '#813F4E', accent: '#E5B866' },
  { name: 'North Ferry Broadcasting', color: '#365B76', accent: '#D4B976' },
];

/** Select a station from a private deterministic stream, independent of game draws. */
export function pickStation(seed: number, override: Partial<StationSpec> = {}): StationSpec {
  const station = makeRng(hashSeed(`${seed}:station`)).pick(STATIONS);
  return { ...station, ...override };
}
export const ISSUES = ['Cost of living','Health care','Jobs and wages','Immigration','Climate and energy','Education','Housing','Public safety','Taxes','Democracy','Foreign policy','Infrastructure'];

/** Regular 2028 governor elections. Candidates/results remain fictional.
 * Four-year states: https://www.ncsl.org/elections-and-campaigns/2030-redistricting-election-dates-for-legislators-and-governors
 * NH and VT elect governors every two years: https://www.nga.org/governors/powers-and-authority/
 */
export const GOVERNOR_STATES_2028 = ['DE', 'IN', 'MO', 'MT', 'NH', 'NC', 'ND', 'UT', 'VT', 'WA', 'WV'] as const;
