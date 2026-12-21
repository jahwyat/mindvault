// Daily Mystery: country and influential-person days. Hand-written, well-known subjects only.
// Clues run hard → easy; keep the opening `fact` interesting but not a giveaway.

export interface MysteryCountry {
  name: string;
  continent: string;
  lat: number;
  lon: number;
  /** Population in millions (approximate, recent). */
  pop: number;
  languages: string;
  capital: string;
  landmark: string;
  flag: string;
  fact: string;
}

export interface MysteryPerson {
  name: string;
  /** Birth year (negative = BC); used for "born earlier/later" feedback. */
  born: number;
  died: number | null;
  /** Birth or death year is approximate. */
  circa?: boolean;
  /** Overrides the "Lived" clue when the dates need explaining. */
  lived?: string;
  region: "Europe" | "Asia" | "Africa" | "North America" | "South America" | "Oceania";
  from: string;
  field: string;
  fact: string;
  known: string;
  big: string;
}

const c = (
  name: string, continent: string, lat: number, lon: number, pop: number,
  languages: string, capital: string, landmark: string, flag: string, fact: string,
): MysteryCountry => ({ name, continent, lat, lon, pop, languages, capital, landmark, flag, fact });

export const COUNTRIES: MysteryCountry[] = [
  // Africa
  c("Egypt", "Africa", 26.8, 30.8, 112, "Arabic", "Cairo", "the Great Pyramid of Giza", "Red, white and black horizontal stripes with a golden eagle in the middle", "Nearly all of its people live on about 5% of its land, along one river valley and delta."),
  c("Morocco", "Africa", 31.8, -7.1, 37, "Arabic and Berber (Tamazight)", "Rabat", "the old walled medina of Marrakesh", "Red with a green five-pointed star outline", "Its city of Fez is home to al-Qarawiyyin, often called the oldest university still operating, founded in 859."),
  c("South Africa", "Africa", -30.6, 22.9, 63, "Twelve official languages, including Zulu, Xhosa, Afrikaans and English", "It has three: Pretoria, Cape Town and Bloemfontein", "Table Mountain", "A sideways green Y shape with red, blue, black, white and gold", "Two Nobel Peace Prize winners once lived on the same street, Vilakazi Street in Soweto."),
  c("Nigeria", "Africa", 9.1, 8.7, 230, "English (official), plus Hausa, Yoruba and Igbo", "Abuja", "Nollywood, one of the world's biggest film industries", "Three vertical stripes: green, white, green", "Its capital moved inland from a huge coastal city to a planned city in 1991."),
  c("Kenya", "Africa", 0.0, 37.9, 56, "Swahili and English", "Nairobi", "the Maasai Mara and its great wildebeest migration", "Black, red and green stripes edged in white, with a Maasai shield and two spears", "The equator runs through it, and its distance runners are among the most successful in Olympic history."),
  c("Ethiopia", "Africa", 9.1, 40.5, 127, "Amharic, plus Oromo and many others", "Addis Ababa", "the rock-cut churches of Lalibela", "Green, yellow and red stripes with a blue disc and a yellow star", "Its own calendar has 13 months, and coffee is believed to have first been used there."),
  c("Tanzania", "Africa", -6.4, 34.9, 67, "Swahili and English", "Dodoma", "Mount Kilimanjaro, Africa's highest peak", "A black diagonal band edged in yellow, between green and blue triangles", "Its name blends the names of two states that united in 1964."),
  c("Ghana", "Africa", 7.9, -1.0, 34, "English", "Accra", "Cape Coast Castle, a former slave-trading fort", "Red, gold and green stripes with a black star", "In 1957 it became the first sub-Saharan African colony to win independence."),
  c("Madagascar", "Africa", -18.8, 46.9, 31, "Malagasy and French", "Antananarivo", "the Avenue of the Baobabs", "A white vertical stripe beside red and green horizontal stripes", "Lemurs live in the wild only here."),
  // Asia
  c("China", "Asia", 35.9, 104.2, 1410, "Mandarin Chinese", "Beijing", "the Great Wall", "Red with one large and four small yellow stars", "It spans five geographic time zones, but the whole country runs on a single clock."),
  c("India", "Asia", 20.6, 79.0, 1440, "Hindi and English, plus 20 other official languages", "New Delhi", "the Taj Mahal", "Saffron, white and green stripes with a blue 24-spoke wheel", "It makes more films each year than any other country."),
  c("Japan", "Asia", 36.2, 138.3, 124, "Japanese", "Tokyo", "Mount Fuji", "A red circle on a white background", "It is made up of more than 14,000 islands."),
  c("South Korea", "Asia", 35.9, 127.8, 52, "Korean", "Seoul", "Gyeongbokgung Palace", "White with a red-and-blue circle and four black bar symbols", "Its alphabet was created in the 1440s by order of King Sejong."),
  c("North Korea", "Asia", 40.3, 127.5, 26, "Korean", "Pyongyang", "the Ryugyong Hotel, a 105-story pyramid-shaped tower", "Blue, red, blue stripes with a red star in a white circle", "Tourists there must normally be escorted by official guides at all times."),
  c("Thailand", "Asia", 15.9, 100.9, 72, "Thai", "Bangkok", "the Grand Palace and the Temple of the Emerald Buddha", "Red, white and blue stripes, with a wide blue band in the middle", "It is the only Southeast Asian country never colonized by a European power."),
  c("Vietnam", "Asia", 14.1, 108.3, 100, "Vietnamese", "Hanoi", "Hạ Long Bay", "Red with a yellow five-pointed star", "It is the world's second-biggest coffee exporter, after Brazil."),
  c("Indonesia", "Asia", -0.8, 113.9, 280, "Indonesian", "Jakarta", "Borobudur, the world's largest Buddhist temple", "Two horizontal stripes: red over white", "It has more Muslims than any other country."),
  c("the Philippines", "Asia", 12.9, 121.8, 115, "Filipino and English", "Manila", "the Chocolate Hills of Bohol", "Blue over red, with a white triangle holding a gold sun and three stars", "Its flag is flown upside down, red stripe on top, in time of war."),
  c("Malaysia", "Asia", 4.2, 101.9, 34, "Malay", "Kuala Lumpur", "the Petronas Twin Towers", "Red and white stripes, with a blue corner holding a yellow crescent and star", "The South China Sea splits it into two parts, one of them on the island of Borneo."),
  c("Singapore", "Asia", 1.35, 103.8, 6, "English, Malay, Mandarin and Tamil", "It's a city-state: the capital is the country itself", "Marina Bay Sands", "Red over white, with a white crescent and five stars", "Selling chewing gum there has been banned since 1992."),
  c("Mongolia", "Asia", 46.9, 103.8, 3.5, "Mongolian", "Ulaanbaatar", "the Gobi Desert", "Red, blue, red vertical stripes with a yellow symbol on the left", "It is the most sparsely populated country in the world."),
  c("Kazakhstan", "Asia", 48.0, 66.9, 20, "Kazakh and Russian", "Astana", "the Baikonur Cosmodrome, the world's first spaceport", "Sky blue with a golden sun and a soaring eagle", "It is the largest landlocked country in the world."),
  c("Bangladesh", "Asia", 23.7, 90.4, 173, "Bengali", "Dhaka", "the Sundarbans mangrove forest, home of Bengal tigers", "A red disc on a green background", "It is one of the most densely populated large countries on Earth."),
  c("Pakistan", "Asia", 30.4, 69.3, 245, "Urdu and English", "Islamabad", "the Badshahi Mosque in Lahore", "Green with a white crescent and star, and a white stripe on the left", "It was created in 1947 when British India was partitioned."),
  c("Nepal", "Asia", 28.4, 84.1, 30, "Nepali", "Kathmandu", "Mount Everest, on its northern border", "Two stacked red triangles: the only national flag that isn't a rectangle", "It was the world's last Hindu kingdom, until it became a republic in 2008."),
  c("Iran", "Asia", 32.4, 53.7, 90, "Persian (Farsi)", "Tehran", "the ruins of Persepolis", "Green, white and red stripes with a red emblem in the center", "Its new year, Nowruz, begins on the spring equinox."),
  c("Iraq", "Asia", 33.2, 43.7, 46, "Arabic and Kurdish", "Baghdad", "the ruins of ancient Babylon", "Red, white and black stripes with green Arabic script", "Most of ancient Mesopotamia, 'the land between two rivers', lies within it."),
  c("Saudi Arabia", "Asia", 23.9, 45.1, 33, "Arabic", "Riyadh", "the Great Mosque of Mecca", "Green with white Arabic script and a sword", "It has no permanent rivers."),
  c("the United Arab Emirates", "Asia", 23.4, 53.8, 10, "Arabic", "Abu Dhabi", "the Burj Khalifa, the world's tallest building", "Green, white and black stripes with a red vertical band", "It is a federation of seven monarchies."),
  c("Turkey", "Asia", 39.0, 35.2, 85, "Turkish", "Ankara", "the Hagia Sophia", "Red with a white crescent and star", "Its largest city sits on two continents, split by the Bosphorus strait."),
  // Europe
  c("France", "Europe", 46.2, 2.2, 68, "French", "Paris", "the Eiffel Tower", "Blue, white and red vertical stripes", "It is the most visited country in the world by international tourists."),
  c("Germany", "Europe", 51.2, 10.5, 84, "German", "Berlin", "Neuschwanstein Castle", "Black, red and gold horizontal stripes", "Long stretches of its national highways have no general speed limit."),
  c("Italy", "Europe", 41.9, 12.6, 59, "Italian", "Rome", "the Colosseum", "Green, white and red vertical stripes", "Two independent countries lie entirely inside its borders."),
  c("Spain", "Europe", 40.5, -3.7, 48, "Spanish, plus Catalan, Basque and Galician", "Madrid", "the Sagrada Família in Barcelona", "Red, yellow, red stripes with a coat of arms", "Its national anthem has no official lyrics."),
  c("Portugal", "Europe", 39.4, -8.2, 10.6, "Portuguese", "Lisbon", "the Belém Tower", "Green and red with a coat of arms on a golden globe", "It has the oldest alliance still in force, signed with England in 1373."),
  c("the United Kingdom", "Europe", 55.4, -3.4, 69, "English", "London", "Big Ben and the Houses of Parliament", "Red and white crosses on blue", "It is made up of four countries."),
  c("Ireland", "Europe", 53.4, -8.2, 5.3, "Irish and English", "Dublin", "the Cliffs of Moher", "Green, white and orange vertical stripes", "It has no native snakes."),
  c("the Netherlands", "Europe", 52.1, 5.3, 18, "Dutch", "Amsterdam (the government sits in The Hague)", "the windmills of Kinderdijk", "Red, white and blue horizontal stripes", "About a quarter of its land lies below sea level."),
  c("Belgium", "Europe", 50.5, 4.5, 11.8, "Dutch, French and German", "Brussels", "the Atomium", "Black, yellow and red vertical stripes", "It once went 541 days without a newly formed government, in 2010–2011."),
  c("Switzerland", "Europe", 46.8, 8.2, 9, "German, French, Italian and Romansh", "Bern", "the Matterhorn", "A white cross on a square red flag", "It has stayed neutral in international wars since 1815."),
  c("Austria", "Europe", 47.5, 14.6, 9.1, "German", "Vienna", "Schönbrunn Palace", "Red, white, red horizontal stripes", "Its capital has hosted a famous New Year's Day concert of waltzes since 1939."),
  c("Greece", "Europe", 39.1, 21.8, 10.4, "Greek", "Athens", "the Parthenon on the Acropolis", "Nine blue and white stripes with a white cross in the corner", "It has about 6,000 islands, but only a couple of hundred are inhabited."),
  c("Russia", "Europe", 61.5, 105.3, 144, "Russian", "Moscow", "Red Square and St. Basil's Cathedral", "White, blue and red horizontal stripes", "It spans 11 time zones."),
  c("Poland", "Europe", 51.9, 19.1, 37, "Polish", "Warsaw", "the Wieliczka Salt Mine", "White over red", "Its capital's old town was almost totally destroyed in World War II and rebuilt from paintings and photos."),
  c("Sweden", "Europe", 60.1, 18.6, 10.5, "Swedish", "Stockholm", "the Icehotel, rebuilt from ice every winter", "A yellow cross on blue", "Most of the Nobel Prizes are handed out in its capital every December."),
  c("Norway", "Europe", 60.5, 8.5, 5.5, "Norwegian", "Oslo", "the Geirangerfjord", "A blue cross outlined in white, on red", "The Nobel Peace Prize is awarded in its capital."),
  c("Denmark", "Europe", 56.3, 9.5, 6, "Danish", "Copenhagen", "the Little Mermaid statue", "A white cross on red: the oldest national flag still in use", "LEGO was invented there."),
  c("Finland", "Europe", 61.9, 25.7, 5.6, "Finnish and Swedish", "Helsinki", "Santa Claus Village on the Arctic Circle", "A blue cross on white", "It has roughly 3 million saunas for about 5.6 million people."),
  c("Iceland", "Europe", 64.9, -19.0, 0.4, "Icelandic", "Reykjavík", "the Blue Lagoon", "A red cross outlined in white, on blue", "It has no standing army."),
  c("the Czech Republic", "Europe", 49.8, 15.5, 10.9, "Czech", "Prague", "the Charles Bridge", "White over red, with a blue triangle on the left", "Its people drink more beer per person than any other country's."),
  c("Hungary", "Europe", 47.2, 19.5, 9.6, "Hungarian", "Budapest", "its Parliament building on the Danube", "Red, white and green horizontal stripes", "The Rubik's Cube was invented there."),
  c("Ukraine", "Europe", 48.4, 31.2, 38, "Ukrainian", "Kyiv", "St. Sophia's Cathedral", "Blue over yellow", "It is the largest country lying entirely within Europe."),
  c("Croatia", "Europe", 45.1, 15.2, 3.9, "Croatian", "Zagreb", "the walled old town of Dubrovnik", "Red, white and blue stripes with a red-and-white checkered shield", "The necktie takes its name (cravat) from its 17th-century soldiers."),
  c("Romania", "Europe", 45.9, 24.97, 19, "Romanian", "Bucharest", "Bran Castle, often called Dracula's Castle", "Blue, yellow and red vertical stripes", "Its Palace of the Parliament is one of the heaviest buildings in the world."),
  // North America
  c("the United States", "North America", 39.8, -98.6, 335, "English", "Washington, D.C.", "the Statue of Liberty", "13 red and white stripes with 50 white stars on blue", "It created the world's first national park, in 1872."),
  c("Canada", "North America", 56.1, -106.3, 41, "English and French", "Ottawa", "the CN Tower", "A red maple leaf on white, between two red bands", "It has the longest coastline of any country."),
  c("Mexico", "North America", 23.6, -102.6, 130, "Spanish", "Mexico City", "Chichén Itzá", "Green, white and red vertical stripes with an eagle eating a snake", "Corn, chocolate and chili peppers were all first domesticated in its region."),
  c("Cuba", "North America", 21.5, -77.8, 11, "Spanish", "Havana", "the tobacco fields of the Viñales Valley", "Five blue and white stripes with a red triangle and a white star", "It is the largest island in the Caribbean."),
  c("Jamaica", "North America", 18.1, -77.3, 2.8, "English", "Kingston", "Dunn's River Falls", "A gold diagonal cross with green and black triangles", "Its bobsled team at the 1988 Winter Olympics inspired the film Cool Runnings."),
  c("Panama", "North America", 8.5, -80.8, 4.5, "Spanish", "Panama City", "a canal linking the Atlantic and Pacific oceans", "Quartered red, white and blue, with a blue star and a red star", "Its S-shape means you can watch the sun rise over the Pacific there."),
  c("Costa Rica", "North America", 9.7, -83.8, 5.2, "Spanish", "San José", "the Arenal Volcano", "Blue, white and red stripes, with a wide red band in the middle", "It abolished its army in 1948."),
  // South America
  c("Brazil", "South America", -14.2, -51.9, 212, "Portuguese", "Brasília", "the Christ the Redeemer statue", "Green with a yellow diamond and a blue starry globe", "It borders every other South American country except two."),
  c("Argentina", "South America", -38.4, -63.6, 46, "Spanish", "Buenos Aires", "the Perito Moreno Glacier", "Light blue and white stripes with a golden sun", "It is home to the highest peak in the Americas, Aconcagua."),
  c("Chile", "South America", -35.7, -71.5, 19.6, "Spanish", "Santiago", "the moai statues of Easter Island", "White over red, with a blue square holding a white star", "It is about 2,700 miles long but averages only about 110 miles wide."),
  c("Peru", "South America", -9.2, -75.0, 34, "Spanish and Quechua", "Lima", "Machu Picchu", "Red, white, red vertical stripes", "Potatoes were first domesticated there, and it grows thousands of varieties."),
  c("Colombia", "South America", 4.6, -74.3, 52, "Spanish", "Bogotá", "the walled city of Cartagena", "Yellow, blue and red stripes, with yellow taking the top half", "It is the only South American country with coastlines on both the Pacific and the Caribbean."),
  c("Venezuela", "South America", 6.4, -66.6, 28, "Spanish", "Caracas", "Angel Falls, the world's tallest uninterrupted waterfall", "Yellow, blue and red stripes with an arc of eight white stars", "It has the largest proven oil reserves in the world."),
  c("Ecuador", "South America", -1.8, -78.2, 18, "Spanish", "Quito", "the Galápagos Islands", "Yellow, blue and red stripes with a coat of arms featuring a condor", "The point on Earth's surface farthest from its center is the summit of its volcano Chimborazo."),
  c("Bolivia", "South America", -16.3, -63.6, 12.4, "Spanish, Quechua, Aymara and others", "Sucre (the government sits in La Paz)", "the Salar de Uyuni salt flat", "Red, yellow and green horizontal stripes", "It still has a navy even though it's landlocked."),
  // Oceania
  c("Australia", "Oceania", -25.3, 133.8, 27, "English", "Canberra", "the Sydney Opera House", "Blue with the Union Jack, a large white star and the Southern Cross", "Its capital was purpose-built as a compromise between its two biggest cities."),
  c("New Zealand", "Oceania", -40.9, 174.9, 5.3, "English, Māori and NZ Sign Language", "Wellington", "the Hobbiton movie set", "Blue with the Union Jack and four red stars of the Southern Cross", "In 1893 it became the first self-governing country to give women the vote."),
];

type Region = MysteryPerson["region"];
const p = (
  name: string, born: number, died: number | null, region: Region, from: string, field: string,
  fact: string, known: string, big: string, extra: Partial<MysteryPerson> = {},
): MysteryPerson => ({ name, born, died, region, from, field, fact, known, big, ...extra });
const circa = { circa: true };

export const PEOPLE: MysteryPerson[] = [
  // Science & medicine
  p("Isaac Newton", 1643, 1727, "Europe", "England", "Science", "He ran the Royal Mint for decades and personally hunted down counterfeiters.", "A falling apple supposedly got him thinking about gravity.", "He described the laws of motion and universal gravitation."),
  p("Albert Einstein", 1879, 1955, "Europe", "Germany (later Switzerland and the U.S.)", "Science", "He was offered the presidency of Israel in 1952 and turned it down.", "His most famous equation is E = mc².", "He developed the theory of relativity."),
  p("Charles Darwin", 1809, 1882, "Europe", "England", "Science", "He married his first cousin, Emma Wedgwood, of the famous pottery family.", "He sailed on HMS Beagle and studied the finches and tortoises of the Galápagos.", "He wrote On the Origin of Species and proposed evolution by natural selection."),
  p("Galileo Galilei", 1564, 1642, "Europe", "Italy", "Science", "One of his fingers is on display in a museum in Florence.", "He discovered the four largest moons of Jupiter with his telescope.", "He was tried by the Inquisition for teaching that the Earth moves around the Sun."),
  p("Marie Curie", 1867, 1934, "Europe", "Poland (worked in France)", "Science", "Her notebooks are still radioactive and are kept in lead-lined boxes.", "She discovered the elements polonium and radium.", "She was the first person to win Nobel Prizes in two different sciences."),
  p("Nicolaus Copernicus", 1473, 1543, "Europe", "Poland", "Science", "He was a church canon who also wrote about money and inflation.", "His great book was published the year he died.", "He proposed that the Earth goes around the Sun, not the other way around."),
  p("Archimedes", -287, -212, "Europe", "Ancient Greece (Syracuse, Sicily)", "Science", "He was killed by a Roman soldier when his city fell, reportedly while drawing circles in the sand.", "He worked out how to measure volume by water displacement.", "He supposedly ran through the streets shouting 'Eureka!'", circa),
  p("Pythagoras", -570, -495, "Europe", "Ancient Greece", "Science", "His followers reportedly refused to eat beans.", "He led a secretive school in southern Italy.", "His famous theorem says a² + b² = c².", circa),
  p("Louis Pasteur", 1822, 1895, "Europe", "France", "Science", "Early in his career he discovered that some molecules come in mirror-image forms.", "He developed the first rabies vaccine.", "His heating process to kill germs in milk and wine is named after him."),
  p("Alexander Fleming", 1881, 1955, "Europe", "Scotland", "Science", "He shared the 1945 Nobel Prize in Medicine.", "His big discovery came from mold growing on a dish he left out while on vacation.", "He discovered penicillin."),
  p("Florence Nightingale", 1820, 1910, "Europe", "England", "Science", "She was a pioneer of statistics and invented a kind of pie chart.", "She was named after the Italian city where she was born.", "Called 'the Lady with the Lamp', she founded modern nursing during the Crimean War."),
  p("Stephen Hawking", 1942, 2018, "Europe", "England", "Science", "He was born exactly 300 years after Galileo died.", "He spoke through a computer voice after losing the use of his own.", "He wrote A Brief History of Time and studied black holes."),
  p("Alan Turing", 1912, 1954, "Europe", "England", "Science", "He was a world-class marathon runner who nearly made the 1948 Olympic team.", "He proposed a test of whether a machine can think.", "He helped crack the German Enigma code at Bletchley Park."),
  p("Ada Lovelace", 1815, 1852, "Europe", "England", "Science", "Her father was the poet Lord Byron.", "She worked with Charles Babbage on his Analytical Engine.", "She is often called the first computer programmer."),
  p("Sigmund Freud", 1856, 1939, "Europe", "Austria", "Science", "He fled to London in 1938 after the Nazis took over his country.", "He wrote The Interpretation of Dreams.", "He founded psychoanalysis."),
  p("Dmitri Mendeleev", 1834, 1907, "Europe", "Russia", "Science", "Element 101 is named after him.", "He left gaps for elements nobody had found yet, and predicted their properties.", "He created the periodic table of the elements."),
  p("Gregor Mendel", 1822, 1884, "Europe", "the Austrian Empire (now the Czech Republic)", "Science", "He was a friar who became abbot of his monastery.", "His work was ignored until about 16 years after his death.", "He discovered the basic laws of heredity by breeding pea plants."),
  p("Jonas Salk", 1914, 1995, "North America", "the United States", "Science", "He tested his vaccine on himself and his own family.", "He refused to patent his vaccine, asking 'Could you patent the sun?'", "He developed the first successful polio vaccine."),
  p("Tim Berners-Lee", 1955, null, "Europe", "England", "Science", "He was knighted in 2004.", "He did his famous work at CERN, the physics lab in Switzerland.", "He invented the World Wide Web."),
  // Invention & business
  p("Thomas Edison", 1847, 1931, "North America", "the United States", "Invention & Business", "He was hard of hearing from childhood.", "His lab in Menlo Park, New Jersey, earned him a famous nickname.", "He invented the phonograph and a long-lasting light bulb."),
  p("Nikola Tesla", 1856, 1943, "Europe", "the Austrian Empire (now Croatia); later the U.S.", "Invention & Business", "A unit of magnetic field strength is named after him.", "He worked for Thomas Edison before they became rivals.", "He pioneered alternating-current (AC) power, and an electric-car company is named after him."),
  p("Alexander Graham Bell", 1847, 1922, "Europe", "Scotland (later the U.S. and Canada)", "Invention & Business", "His mother and his wife were both deaf, and he taught deaf students.", "He helped found the National Geographic Society.", "He received the first U.S. patent for the telephone, in 1876."),
  p("Johannes Gutenberg", 1400, 1468, "Europe", "Germany", "Invention & Business", "He was a goldsmith by trade.", "About 180 copies of his famous Bible were printed.", "He introduced movable-type printing to Europe.", { circa: true, lived: "Born around 1400; died in 1468." }),
  p("Henry Ford", 1863, 1947, "North America", "the United States", "Invention & Business", "His first car company, started in 1899, failed.", "In 1914 he paid his workers a then-huge $5 a day.", "He mass-produced the Model T on a moving assembly line."),
  p("Steve Jobs", 1955, 2011, "North America", "the United States", "Invention & Business", "He was adopted; his biological father was a Syrian-born student.", "He was forced out of his own company in 1985 and returned in 1997.", "He co-founded Apple and introduced the iPhone."),
  p("Bill Gates", 1955, null, "North America", "the United States", "Invention & Business", "He dropped out of Harvard in 1975.", "His foundation has spent billions fighting diseases like polio and malaria.", "He co-founded Microsoft."),
  p("Walt Disney", 1901, 1966, "North America", "the United States", "Arts", "He won 22 Academy Awards, more than anyone else in history.", "He voiced Mickey Mouse himself for many years.", "He co-created Mickey Mouse and opened a famous theme park in Anaheim in 1955."),
  // Exploration, aviation & space
  p("Christopher Columbus", 1451, 1506, "Europe", "Italy (Genoa); sailed for Spain", "Exploration", "He died still believing he had reached Asia.", "His ships were the Niña, the Pinta and the Santa María.", "Sailing for Spain, he reached the Americas in 1492."),
  p("Ferdinand Magellan", 1480, 1521, "Europe", "Portugal; sailed for Spain", "Exploration", "He named the Pacific Ocean for its calm waters.", "He was killed in the Philippines in 1521.", "He led the first expedition to sail around the world, though he didn't survive it."),
  p("Marco Polo", 1254, 1324, "Europe", "Italy (Venice)", "Exploration", "He told his travel stories to a cellmate while a prisoner of war in Genoa.", "He said he served at the court of Kublai Khan.", "This Venetian merchant described his journey along the Silk Road to China."),
  p("Vasco da Gama", 1469, 1524, "Europe", "Portugal", "Exploration", "He died of malaria in India while serving as its viceroy.", "He sailed around Africa's Cape of Good Hope in 1497.", "He was the first European to reach India by sea.", circa),
  p("Leif Erikson", 970, 1020, "Europe", "Iceland (a Norseman)", "Exploration", "His father, Erik the Red, founded the first Norse settlement in Greenland.", "He called the land he found Vinland.", "This Viking reached North America about 500 years before Columbus.", circa),
  p("James Cook", 1728, 1779, "Europe", "England", "Exploration", "He was killed in Hawaii in 1779.", "He commanded the ship Endeavour.", "He charted New Zealand and the east coast of Australia."),
  p("Roald Amundsen", 1872, 1928, "Europe", "Norway", "Exploration", "He was also one of the first to fly over the North Pole, by airship in 1926.", "He beat Robert Falcon Scott in a famous race.", "He led the first expedition to reach the South Pole, in 1911."),
  p("Edmund Hillary", 1919, 2008, "Oceania", "New Zealand", "Exploration", "He worked as a beekeeper.", "His face is on his country's $5 note.", "With Tenzing Norgay, he made the first confirmed climb of Mount Everest, in 1953."),
  p("Hernán Cortés", 1485, 1547, "Europe", "Spain", "Exploration", "He scuttled his own ships so his men couldn't turn back.", "He met the ruler Moctezuma II in 1519.", "This conquistador brought down the Aztec Empire."),
  p("Neil Armstrong", 1930, 2012, "North America", "the United States", "Exploration", "He flew 78 combat missions as a Navy pilot in the Korean War.", "He commanded Apollo 11.", "He was the first person to walk on the Moon."),
  p("Yuri Gagarin", 1934, 1968, "Europe", "the Soviet Union (Russia)", "Exploration", "He died in a training jet crash in 1968.", "His spacecraft was Vostok 1.", "He became the first human in space, in 1961."),
  p("Amelia Earhart", 1897, 1937, "North America", "the United States", "Exploration", "She worked as a nurse's aide in Canada during World War I.", "She vanished over the Pacific in 1937 while trying to fly around the world.", "She was the first woman to fly solo across the Atlantic."),
  p("Charles Lindbergh", 1902, 1974, "North America", "the United States", "Exploration", "His baby son's kidnapping in 1932 was called 'the crime of the century'.", "His plane was the Spirit of St. Louis.", "He made the first solo nonstop flight across the Atlantic, in 1927."),
  // Royalty
  p("Cleopatra", -69, -30, "Africa", "Ancient Egypt", "Royalty", "She was of Macedonian Greek descent, yet the first of her dynasty to learn Egyptian.", "She had relationships with Julius Caesar and Mark Antony.", "She was the last active pharaoh of Egypt."),
  p("Tutankhamun", -1341, -1323, "Africa", "Ancient Egypt", "Royalty", "He became pharaoh at about nine years old.", "His golden death mask is one of the most famous artifacts in the world.", "Howard Carter found this boy king's nearly intact tomb in 1922.", circa),
  p("Ramesses II", -1303, -1213, "Africa", "Ancient Egypt", "Royalty", "He ruled for 66 years and fathered more than 100 children.", "He fought the Hittites at the Battle of Kadesh.", "He built the giant temples at Abu Simbel.", circa),
  p("Hammurabi", -1810, -1750, "Asia", "Babylon (in today's Iraq)", "Royalty", "He spent about 42 years turning a small city-state into an empire.", "His laws included the idea of 'an eye for an eye'.", "This Babylonian king issued one of the oldest written law codes.", { circa: true, lived: "Reigned from about 1792 to 1750 BC." }),
  p("Qin Shi Huang", -259, -210, "Asia", "China", "Royalty", "He reportedly died after taking pills meant to make him immortal.", "He standardized writing, coins and measurements across his realm.", "The first emperor of a unified China, he was buried with the Terracotta Army."),
  p("Augustus", -63, 14, "Europe", "Ancient Rome", "Royalty", "He was the adopted heir of his great-uncle.", "A month of the year is named after him.", "He was the first Roman emperor."),
  p("Nero", 37, 68, "Europe", "Ancient Rome", "Royalty", "He competed as a charioteer and singer at the Olympic Games.", "He blamed Christians for a disaster and persecuted them.", "He was emperor during the Great Fire of Rome in AD 64."),
  p("Constantine the Great", 272, 337, "Europe", "Ancient Rome", "Royalty", "His troops proclaimed him emperor in York, England.", "He made Christianity legal with the Edict of Milan.", "He moved the Roman capital to Byzantium, which was renamed after him.", circa),
  p("Charlemagne", 748, 814, "Europe", "the Frankish kingdom (today's France and Germany)", "Royalty", "He reportedly kept writing tablets under his pillow to practice, but never mastered writing.", "He's often called the 'Father of Europe'.", "He was crowned Emperor of the Romans by the pope on Christmas Day, 800.", circa),
  p("William the Conqueror", 1028, 1087, "Europe", "Normandy (in today's France)", "Royalty", "He ordered the Domesday Book, a vast survey of England.", "His story is told in the Bayeux Tapestry.", "He won the Battle of Hastings in 1066.", circa),
  p("Richard the Lionheart", 1157, 1199, "Europe", "England", "Royalty", "He spent only about six months of his ten-year reign in England.", "He was captured and held for ransom on his way home from crusade.", "This king of England led the Third Crusade."),
  p("Kublai Khan", 1215, 1294, "Asia", "Mongolia", "Royalty", "He tried twice to invade Japan, and storms wrecked both fleets.", "Marco Polo said he served at his court.", "This grandson of Genghis Khan founded the Yuan dynasty in China."),
  p("Mansa Musa", 1280, 1337, "Africa", "the Mali Empire (West Africa)", "Royalty", "He built the Djinguereber Mosque in Timbuktu.", "His pilgrimage to Mecca in 1324 was so lavish that it drove down the price of gold in Egypt.", "This ruler of the Mali Empire is often called the richest person in history.", circa),
  p("Henry VIII", 1491, 1547, "Europe", "England", "Royalty", "He wasn't born the heir; his older brother Arthur died young.", "He broke from the Roman Catholic Church and founded the Church of England.", "He married six times."),
  p("Elizabeth I", 1533, 1603, "Europe", "England", "Royalty", "Her mother, Anne Boleyn, was executed when she was two.", "Her navy defeated the Spanish Armada in 1588.", "Known as the Virgin Queen, she was the last Tudor monarch."),
  p("Louis XIV", 1638, 1715, "Europe", "France", "Royalty", "He became king at the age of four.", "He turned a hunting lodge into the Palace of Versailles.", "Known as the Sun King, he reigned for 72 years."),
  p("Peter the Great", 1672, 1725, "Europe", "Russia", "Royalty", "He put a tax on beards to push nobles toward Western fashion.", "He toured Western Europe in disguise and worked in a Dutch shipyard.", "He founded St. Petersburg and made it Russia's capital."),
  p("Catherine the Great", 1729, 1796, "Europe", "Russia (born a German princess)", "Royalty", "She was born a German princess named Sophie.", "She took power in a coup against her husband, Peter III.", "She ruled Russia from 1762 to 1796, longer than any other woman."),
  p("Queen Victoria", 1819, 1901, "Europe", "the United Kingdom", "Royalty", "She proposed to her husband, Prince Albert, rather than the other way around.", "She took the title Empress of India.", "She reigned for 63 years, and an era is named after her."),
  // Military
  p("Alexander the Great", -356, -323, "Europe", "Macedon (ancient Greece)", "Military", "He named a city after his horse, Bucephalus.", "He was tutored by Aristotle as a teenager.", "He built an empire from Greece to India and died at 32."),
  p("Julius Caesar", -100, -44, "Europe", "Ancient Rome", "Military", "As a young man he was kidnapped by pirates, and later had them executed.", "He crossed the Rubicon in 49 BC, starting a civil war.", "He was assassinated on the Ides of March, 44 BC."),
  p("Hannibal", -247, -183, "Africa", "Carthage (in today's Tunisia)", "Military", "His father reportedly made him swear eternal hatred of Rome as a boy.", "He crushed a Roman army at Cannae in 216 BC.", "He crossed the Alps with war elephants to attack Rome.", circa),
  p("Attila the Hun", 406, 453, "Europe", "the Huns, a nomadic people", "Military", "He died on his wedding night.", "The Romans called him 'the Scourge of God'.", "He led his people against both halves of the Roman Empire.", circa),
  p("Genghis Khan", 1162, 1227, "Asia", "Mongolia", "Military", "His birth name was Temüjin.", "He united the nomadic tribes of the steppe in 1206.", "He founded the Mongol Empire.", circa),
  p("Saladin", 1137, 1193, "Asia", "Kurdish; ruled Egypt and Syria", "Military", "He gave away so much that he died with little money of his own.", "He fought Richard the Lionheart in the Third Crusade.", "He recaptured Jerusalem from the Crusaders in 1187."),
  p("Joan of Arc", 1412, 1431, "Europe", "France", "Military", "She was declared a saint in 1920, nearly 500 years after her death.", "She said saints' voices told her to drive the English out of France.", "Known as the Maid of Orléans, she was burned at the stake at 19.", circa),
  p("Tokugawa Ieyasu", 1543, 1616, "Asia", "Japan", "Military", "As a child he was held hostage by rival clans.", "He won the Battle of Sekigahara in 1600.", "He founded the shogunate that ruled Japan until 1868."),
  p("Napoleon Bonaparte", 1769, 1821, "Europe", "France (born on Corsica)", "Military", "He was born on Corsica just a year after France took the island from Genoa.", "He crowned himself Emperor of the French in 1804.", "He was defeated at Waterloo in 1815 and exiled to Saint Helena."),
  p("Ulysses S. Grant", 1822, 1885, "North America", "the United States", "Military", "His real first name was Hiram.", "He finished his memoirs just days before he died.", "He led the Union Army to victory in the Civil War, then became president."),
  p("Robert E. Lee", 1807, 1870, "North America", "the United States", "Military", "His family's estate became Arlington National Cemetery.", "He surrendered at Appomattox Court House in 1865.", "He commanded the Confederate Army of Northern Virginia."),
  p("Sitting Bull", 1831, 1890, "North America", "the Lakota Sioux (in today's U.S.)", "Military", "He toured for a time with Buffalo Bill's Wild West show.", "He was killed during an attempted arrest in 1890.", "This Lakota leader helped defeat Custer at the Little Bighorn.", circa),
  p("Dwight D. Eisenhower", 1890, 1969, "North America", "the United States", "Military", "He launched the Interstate Highway System.", "His nickname was 'Ike'.", "He commanded the D-Day invasion, then became president."),
  // Politics
  p("George Washington", 1732, 1799, "North America", "the United States", "Politics", "He ran a profitable whiskey distillery at his Virginia estate.", "He commanded the Continental Army in the American Revolution.", "He was the first President of the United States."),
  p("Thomas Jefferson", 1743, 1826, "North America", "the United States", "Politics", "He died on July 4, 1826, the same day as John Adams.", "He founded the University of Virginia.", "He wrote the Declaration of Independence and became the third president."),
  p("Benjamin Franklin", 1706, 1790, "North America", "the United States", "Politics", "He invented bifocals and a musical instrument called the glass armonica.", "He flew a kite in a thunderstorm to show that lightning is electricity.", "This Founding Father is on the $100 bill."),
  p("Alexander Hamilton", 1755, 1804, "North America", "the United States (born on Nevis)", "Politics", "He was born in the Caribbean, on the island of Nevis.", "He was the first Secretary of the Treasury.", "He was killed in a duel with Aaron Burr, and he's on the $10 bill.", { circa: true, lived: "Born in 1755 or 1757; died in 1804." }),
  p("Paul Revere", 1735, 1818, "North America", "the United States", "Politics", "He was a silversmith who also made false teeth.", "Lanterns in Boston's Old North Church signaled him: 'one if by land, two if by sea'.", "He made a famous midnight ride in 1775 to warn that British troops were coming."),
  p("Abraham Lincoln", 1809, 1865, "North America", "the United States", "Politics", "He is the only U.S. president to hold a patent, for a device to lift boats over sandbars.", "He delivered the Gettysburg Address.", "He issued the Emancipation Proclamation and led the Union through the Civil War."),
  p("Theodore Roosevelt", 1858, 1919, "North America", "the United States", "Politics", "He gave a speech of about 90 minutes right after being shot in the chest in 1912.", "The teddy bear is named after him.", "He led the Rough Riders and became president after McKinley was assassinated."),
  p("Franklin D. Roosevelt", 1882, 1945, "North America", "the United States", "Politics", "An illness paralyzed him from the waist down at age 39.", "He spoke to the nation in radio 'fireside chats'.", "He was elected president four times and launched the New Deal."),
  p("Eleanor Roosevelt", 1884, 1962, "North America", "the United States", "Politics", "She wrote a newspaper column called 'My Day' for nearly 27 years.", "Her uncle was also a U.S. president.", "As First Lady and later a UN delegate, she helped write the Universal Declaration of Human Rights."),
  p("John F. Kennedy", 1917, 1963, "North America", "the United States", "Politics", "He won a Pulitzer Prize for his book Profiles in Courage.", "He faced down the Soviets in the Cuban Missile Crisis.", "He was assassinated in Dallas in 1963."),
  p("Ronald Reagan", 1911, 2004, "North America", "the United States", "Politics", "He was a sports radio announcer before he became an actor.", "He survived an assassination attempt in 1981.", "This former Hollywood actor told the Soviets to 'tear down this wall'."),
  p("Winston Churchill", 1874, 1965, "Europe", "the United Kingdom", "Politics", "He won the Nobel Prize in Literature in 1953.", "He gave the 'We shall fight on the beaches' speech.", "He led Britain as prime minister through most of World War II."),
  p("Margaret Thatcher", 1925, 2013, "Europe", "the United Kingdom", "Politics", "She worked as a research chemist before going into politics.", "She led Britain through the 1982 Falklands War.", "Known as the Iron Lady, she was Britain's first female prime minister."),
  p("Otto von Bismarck", 1815, 1898, "Europe", "Germany (Prussia)", "Politics", "He set up one of the world's first state pension systems.", "He was called the Iron Chancellor.", "He unified Germany in 1871."),
  p("Charles de Gaulle", 1890, 1970, "Europe", "France", "Politics", "His country's busiest airport is named after him.", "In 1940 he broadcast from London urging his people to keep fighting.", "He led the Free French in World War II and founded the Fifth Republic."),
  p("Vladimir Lenin", 1870, 1924, "Europe", "Russia", "Politics", "His embalmed body is still on display in a mausoleum in Red Square.", "He returned from exile in a sealed train in 1917.", "He led the Bolshevik Revolution and founded the Soviet state."),
  p("Joseph Stalin", 1878, 1953, "Europe", "Georgia (then part of the Russian Empire)", "Politics", "He trained to be a priest before turning to revolution.", "He launched brutal purges and five-year plans in the 1930s.", "He led the Soviet Union through World War II."),
  p("Mikhail Gorbachev", 1931, 2022, "Europe", "the Soviet Union (Russia)", "Politics", "He had a distinctive birthmark on his forehead.", "He introduced the reforms called glasnost and perestroika.", "He was the last leader of the Soviet Union."),
  p("Mustafa Kemal Atatürk", 1881, 1938, "Asia", "Turkey", "Politics", "He switched his country's writing to the Latin alphabet in 1928.", "He commanded troops at Gallipoli in 1915.", "He founded the modern Republic of Turkey."),
  p("Mao Zedong", 1893, 1976, "Asia", "China", "Politics", "He once worked as an assistant in a university library.", "He launched the Cultural Revolution in 1966.", "He founded the People's Republic of China in 1949."),
  p("Nelson Mandela", 1918, 2013, "Africa", "South Africa", "Politics", "His birth name, Rolihlahla, is often translated as 'troublemaker'.", "He shared the 1993 Nobel Peace Prize with F. W. de Klerk.", "He spent 27 years in prison, then became South Africa's first Black president."),
  p("Simón Bolívar", 1783, 1830, "South America", "Venezuela", "Politics", "He was orphaned young and studied in Europe.", "The country of Bolivia is named after him.", "Called El Libertador, he freed much of South America from Spanish rule."),
  p("Fidel Castro", 1926, 2016, "North America", "Cuba", "Politics", "He was a keen baseball player in his youth.", "He survived hundreds of reported assassination plots.", "He led the 1959 Cuban Revolution."),
  p("Che Guevara", 1928, 1967, "South America", "Argentina", "Politics", "He trained as a medical doctor.", "He was captured and executed in Bolivia in 1967.", "This Argentine revolutionary fought alongside Fidel Castro."),
  // Activism & humanitarians
  p("Mahatma Gandhi", 1869, 1948, "Asia", "India", "Activism", "He trained as a lawyer in London and spent 21 years in South Africa.", "He led the Salt March in 1930.", "He led India's independence movement through nonviolent resistance."),
  p("Martin Luther King Jr.", 1929, 1968, "North America", "the United States", "Activism", "He was born with the first name Michael; his father later changed both their names.", "He led the Montgomery bus boycott.", "He gave the 'I Have a Dream' speech in 1963."),
  p("Rosa Parks", 1913, 2005, "North America", "the United States", "Activism", "She was the first woman to lie in honor in the U.S. Capitol Rotunda.", "She was arrested in Montgomery, Alabama, in 1955.", "She refused to give up her bus seat to a white passenger."),
  p("Harriet Tubman", 1822, 1913, "North America", "the United States", "Activism", "She worked as a Union spy and led an armed raid during the Civil War.", "She escaped from slavery in Maryland in 1849.", "She led dozens of enslaved people to freedom on the Underground Railroad.", circa),
  p("Frederick Douglass", 1818, 1895, "North America", "the United States", "Activism", "He was the most photographed American of the 19th century.", "He published an abolitionist newspaper called The North Star.", "He escaped slavery and became a famous abolitionist speaker and writer."),
  p("Susan B. Anthony", 1820, 1906, "North America", "the United States", "Activism", "She appeared on a U.S. dollar coin starting in 1979.", "She was arrested for voting in the 1872 election.", "She led the fight for American women's right to vote."),
  p("Helen Keller", 1880, 1968, "North America", "the United States", "Activism", "She was the first deaf-blind person to earn a bachelor's degree.", "Her teacher, Anne Sullivan, spelled words into her hand.", "She became a famous author and activist despite being deaf and blind."),
  p("Clara Barton", 1821, 1912, "North America", "the United States", "Activism", "After the Civil War she ran an office that traced about 22,000 missing soldiers.", "She was called the 'Angel of the Battlefield'.", "She founded the American Red Cross."),
  p("Malcolm X", 1925, 1965, "North America", "the United States", "Activism", "A pilgrimage to Mecca in 1964 changed his views.", "He wrote his autobiography with Alex Haley.", "This Nation of Islam spokesman was assassinated in 1965."),
  p("Mother Teresa", 1910, 1997, "Asia", "born in Skopje (now North Macedonia); worked in India", "Philosophy & Religion", "Her birth name was Anjezë Gonxhe Bojaxhiu.", "She was declared a saint in 2016.", "She won the 1979 Nobel Peace Prize for her work with the poor of Calcutta."),
  // Philosophy & religion
  p("Confucius", -551, -479, "Asia", "China", "Philosophy & Religion", "Early in life he worked as a keeper of granaries.", "His followers collected his sayings in the Analects.", "His teachings on ethics and family loyalty shaped Chinese culture for over 2,000 years.", circa),
  p("Socrates", -470, -399, "Europe", "Ancient Greece (Athens)", "Philosophy & Religion", "He wrote nothing himself; we know his ideas mainly through his student.", "A question-and-answer style of teaching is named after him.", "He was sentenced to death by drinking hemlock in Athens.", circa),
  p("Plato", -428, -348, "Europe", "Ancient Greece (Athens)", "Philosophy & Religion", "His real name may have been Aristocles; his nickname may refer to his broad shoulders.", "He founded the Academy in Athens.", "He wrote The Republic and was taught by Socrates.", circa),
  p("Aristotle", -384, -322, "Europe", "Ancient Greece", "Philosophy & Religion", "He founded a school called the Lyceum.", "He tutored the young Alexander the Great.", "This student of Plato wrote on logic, ethics, biology and politics."),
  p("Martin Luther", 1483, 1546, "Europe", "Germany", "Philosophy & Religion", "He translated the New Testament into German while hiding in Wartburg Castle.", "He was excommunicated by Pope Leo X.", "He sparked the Protestant Reformation with his 95 Theses in 1517."),
  p("Niccolò Machiavelli", 1469, 1527, "Europe", "Italy (Florence)", "Philosophy & Religion", "He was jailed and tortured after the Medici family returned to power.", "His name became a word for cunning, ruthless politics.", "He wrote The Prince."),
  p("René Descartes", 1596, 1650, "Europe", "France", "Philosophy & Religion", "He died in Stockholm while tutoring Queen Christina of Sweden.", "The x–y coordinate system is named after him.", "He wrote 'I think, therefore I am.'"),
  p("Adam Smith", 1723, 1790, "Europe", "Scotland", "Philosophy & Religion", "He was a professor of moral philosophy at the University of Glasgow.", "He described the 'invisible hand' of the market.", "He wrote The Wealth of Nations, founding modern economics."),
  p("Karl Marx", 1818, 1883, "Europe", "Germany", "Philosophy & Religion", "He is buried in Highgate Cemetery in London.", "He wrote Das Kapital.", "He co-wrote The Communist Manifesto with Friedrich Engels."),
  // Arts
  p("Leonardo da Vinci", 1452, 1519, "Europe", "Italy", "Arts", "He wrote many of his notes in mirror-image script, right to left.", "He sketched designs for flying machines, a tank and a diving suit.", "He painted the Mona Lisa and The Last Supper."),
  p("Michelangelo", 1475, 1564, "Europe", "Italy", "Arts", "A rival sculptor broke his nose in a fight when he was a teenager.", "He sculpted the statue of David.", "He painted the ceiling of the Sistine Chapel."),
  p("Rembrandt", 1606, 1669, "Europe", "the Netherlands", "Arts", "He went bankrupt in 1656.", "He made dozens of self-portraits over his lifetime.", "He painted The Night Watch."),
  p("Vincent van Gogh", 1853, 1890, "Europe", "the Netherlands", "Arts", "He sold very few paintings in his lifetime and relied on his brother Theo.", "He cut off part of his own ear in 1888.", "He painted The Starry Night and Sunflowers."),
  p("Claude Monet", 1840, 1926, "Europe", "France", "Arts", "He built a Japanese-style bridge over the pond in his garden at Giverny.", "His painting Impression, Sunrise gave a whole art movement its name.", "He painted a famous series of water lilies."),
  p("Pablo Picasso", 1881, 1973, "Europe", "Spain", "Arts", "His full baptismal name has more than 20 words.", "He co-founded Cubism.", "He painted Guernica, a protest against the bombing of a Basque town."),
  p("Salvador Dalí", 1904, 1989, "Europe", "Spain", "Arts", "He designed the logo for Chupa Chups lollipops.", "He was famous for his upturned, waxed mustache.", "He painted The Persistence of Memory, with its melting clocks."),
  p("Frida Kahlo", 1907, 1954, "North America", "Mexico", "Arts", "A bus accident at 18 left her in pain for the rest of her life.", "She married the muralist Diego Rivera twice.", "This Mexican painter is famous for her vivid self-portraits."),
  p("Andy Warhol", 1928, 1987, "North America", "the United States", "Arts", "He predicted that everyone would be world-famous for 15 minutes.", "His studio was called The Factory.", "He made pop art prints of Campbell's soup cans and Marilyn Monroe."),
  // Music
  p("Johann Sebastian Bach", 1685, 1750, "Europe", "Germany", "Music", "As a young man he walked about 250 miles to hear a famous organist play.", "He wrote the Brandenburg Concertos.", "This Baroque composer wrote the Toccata and Fugue in D minor and had 20 children."),
  p("Antonio Vivaldi", 1678, 1741, "Europe", "Italy (Venice)", "Music", "He was a priest, nicknamed 'the Red Priest' for his red hair.", "He taught music at an orphanage for girls in Venice.", "He composed The Four Seasons."),
  p("Wolfgang Amadeus Mozart", 1756, 1791, "Europe", "Austria", "Music", "As a child he toured royal courts, even playing with the keyboard covered by a cloth.", "He wrote the operas The Marriage of Figaro and The Magic Flute.", "This child prodigy from Salzburg wrote over 600 works before dying at 35."),
  p("Ludwig van Beethoven", 1770, 1827, "Europe", "Germany (lived in Vienna)", "Music", "He reportedly counted out exactly 60 coffee beans for each cup.", "He kept composing after he went deaf.", "He wrote the Ninth Symphony with its 'Ode to Joy'."),
  p("Frédéric Chopin", 1810, 1849, "Europe", "Poland (lived in Paris)", "Music", "His heart was smuggled back to Warsaw after his death and is kept in a church there.", "He spent most of his adult life in Paris.", "This Polish composer wrote mostly for solo piano, including famous nocturnes."),
  p("Pyotr Ilyich Tchaikovsky", 1840, 1893, "Europe", "Russia", "Music", "He conducted at the opening of Carnegie Hall in New York in 1891.", "He wrote the 1812 Overture, famous for its cannon fire.", "He wrote the music for Swan Lake and The Nutcracker."),
  p("Louis Armstrong", 1901, 1971, "North America", "the United States", "Music", "He learned to play the cornet in a home for boys in New Orleans.", "His nickname was Satchmo.", "This jazz trumpeter sang 'What a Wonderful World'."),
  p("Elvis Presley", 1935, 1977, "North America", "the United States", "Music", "His twin brother, Jesse, was stillborn.", "He lived at Graceland in Memphis.", "He's known as the King of Rock and Roll."),
  p("Bob Marley", 1945, 1981, "North America", "Jamaica", "Music", "He was shot in 1976 and played a concert two days later anyway.", "He was a devoted follower of the Rastafari movement.", "He brought reggae to the world with songs like 'One Love' and 'No Woman, No Cry'."),
  p("Michael Jackson", 1958, 2009, "North America", "the United States", "Music", "In 1985 he bought the rights to most of the Beatles' songs.", "He first did the moonwalk on TV in 1983.", "Known as the King of Pop, he released the album Thriller."),
  // Literature
  p("Dante Alighieri", 1265, 1321, "Europe", "Italy (Florence)", "Literature", "He was exiled from his home city and never returned.", "His lifelong muse was a woman named Beatrice.", "He wrote the Divine Comedy, including the Inferno."),
  p("Miguel de Cervantes", 1547, 1616, "Europe", "Spain", "Literature", "He lost the use of his left hand at the Battle of Lepanto.", "He was held captive by pirates in Algiers for five years.", "He wrote Don Quixote."),
  p("William Shakespeare", 1564, 1616, "Europe", "England", "Literature", "He's credited with bringing hundreds of words into English, like 'swagger' and 'lonely'.", "He was part-owner of the Globe Theatre in London.", "He wrote Romeo and Juliet, Hamlet and Macbeth."),
  p("Jane Austen", 1775, 1817, "Europe", "England", "Literature", "Her novels were first published anonymously, credited only to 'A Lady'.", "Her face appears on the Bank of England £10 note.", "She wrote Pride and Prejudice."),
  p("Victor Hugo", 1802, 1885, "Europe", "France", "Literature", "He spent about 15 years in exile on the island of Guernsey.", "He wrote The Hunchback of Notre-Dame.", "He wrote Les Misérables."),
  p("Edgar Allan Poe", 1809, 1849, "North America", "the United States", "Literature", "He was found delirious in Baltimore and died days later; the cause is still a mystery.", "He's credited with inventing the detective story.", "He wrote 'The Raven' and 'The Tell-Tale Heart'."),
  p("Charles Dickens", 1812, 1870, "Europe", "England", "Literature", "At 12 he worked in a shoe-polish factory while his father was in debtors' prison.", "Many of his novels first came out in monthly installments.", "He wrote A Christmas Carol and Oliver Twist."),
  p("Leo Tolstoy", 1828, 1910, "Europe", "Russia", "Literature", "Late in life he gave up much of his property, and he died at a small railway station.", "He wrote Anna Karenina.", "He wrote War and Peace."),
  p("Mark Twain", 1835, 1910, "North America", "the United States", "Literature", "He was born when Halley's Comet appeared and died the day after it returned.", "He piloted Mississippi River steamboats, which gave him his pen name.", "He wrote The Adventures of Tom Sawyer and Huckleberry Finn."),
  p("Ernest Hemingway", 1899, 1961, "North America", "the United States", "Literature", "He was wounded as an ambulance driver in Italy in World War I.", "His Key West home is still full of six-toed cats.", "He wrote The Old Man and the Sea."),
  p("George Orwell", 1903, 1950, "Europe", "England (born in India)", "Literature", "His real name was Eric Arthur Blair.", "He fought in the Spanish Civil War and was shot in the throat.", "He wrote Animal Farm and Nineteen Eighty-Four."),
  p("Anne Frank", 1929, 1945, "Europe", "born in Germany; lived in the Netherlands", "Literature", "She got her famous diary as a present on her 13th birthday.", "She died at the Bergen-Belsen camp at 15.", "Her diary, written while hiding from the Nazis in Amsterdam, became world-famous."),
  // Sports
  p("Babe Ruth", 1895, 1948, "North America", "the United States", "Sports", "He started his career as a star pitcher for the Boston Red Sox.", "His sale to the Yankees led to talk of a long 'curse' in Boston.", "Nicknamed the Bambino, he hit 60 home runs in 1927."),
  p("Jesse Owens", 1913, 1980, "North America", "the United States", "Sports", "In 1935 he set three world records and tied a fourth in about 45 minutes.", "He befriended his German long-jump rival, Luz Long.", "He won four gold medals at the 1936 Berlin Olympics."),
  p("Jackie Robinson", 1919, 1972, "North America", "the United States", "Sports", "As an Army officer he was court-martialed for refusing to move to the back of a bus, and acquitted.", "His number, 42, is retired across all of Major League Baseball.", "He broke baseball's color barrier with the Brooklyn Dodgers in 1947."),
  p("Muhammad Ali", 1942, 2016, "North America", "the United States", "Sports", "He lit the Olympic cauldron at the 1996 Atlanta Games.", "He was born Cassius Clay.", "This boxer called himself 'The Greatest' and won the heavyweight title three times."),
];

/**
 * Birthdays (New Style / Gregorian) where the exact date is well established; everyone else gets years only.
 * Births before the 1582 calendar reform are left out on purpose.
 */
export const BIRTHDAYS: Record<string, string> = {
  "Isaac Newton": "January 4", "Albert Einstein": "March 14", "Charles Darwin": "February 12", "Marie Curie": "November 7",
  "Louis Pasteur": "December 27", "Alexander Fleming": "August 6", "Florence Nightingale": "May 12", "Stephen Hawking": "January 8",
  "Alan Turing": "June 23", "Ada Lovelace": "December 10", "Sigmund Freud": "May 6", "Dmitri Mendeleev": "February 8",
  "Gregor Mendel": "July 20", "Jonas Salk": "October 28", "Tim Berners-Lee": "June 8", "Thomas Edison": "February 11",
  "Nikola Tesla": "July 10", "Alexander Graham Bell": "March 3", "Henry Ford": "July 30", "Steve Jobs": "February 24",
  "Bill Gates": "October 28", "Walt Disney": "December 5", "James Cook": "November 7", "Roald Amundsen": "July 16",
  "Edmund Hillary": "July 20", "Neil Armstrong": "August 5", "Yuri Gagarin": "March 9", "Amelia Earhart": "July 24",
  "Charles Lindbergh": "February 4", "Louis XIV": "September 5", "Peter the Great": "June 9", "Catherine the Great": "May 2",
  "Queen Victoria": "May 24", "Napoleon Bonaparte": "August 15", "Ulysses S. Grant": "April 27", "Robert E. Lee": "January 19",
  "Dwight D. Eisenhower": "October 14", "George Washington": "February 22", "Thomas Jefferson": "April 13",
  "Benjamin Franklin": "January 17", "Paul Revere": "January 1", "Abraham Lincoln": "February 12", "Theodore Roosevelt": "October 27",
  "Franklin D. Roosevelt": "January 30", "Eleanor Roosevelt": "October 11", "John F. Kennedy": "May 29", "Ronald Reagan": "February 6",
  "Winston Churchill": "November 30", "Margaret Thatcher": "October 13", "Otto von Bismarck": "April 1", "Charles de Gaulle": "November 22",
  "Vladimir Lenin": "April 22", "Joseph Stalin": "December 18", "Mikhail Gorbachev": "March 2", "Mao Zedong": "December 26",
  "Nelson Mandela": "July 18", "Simón Bolívar": "July 24", "Fidel Castro": "August 13", "Che Guevara": "June 14",
  "Mahatma Gandhi": "October 2", "Martin Luther King Jr.": "January 15", "Rosa Parks": "February 4", "Susan B. Anthony": "February 15",
  "Helen Keller": "June 27", "Clara Barton": "December 25", "Malcolm X": "May 19", "Mother Teresa": "August 26",
  "René Descartes": "March 31", "Karl Marx": "May 5", "Rembrandt": "July 15", "Vincent van Gogh": "March 30", "Claude Monet": "November 14",
  "Pablo Picasso": "October 25", "Salvador Dalí": "May 11", "Frida Kahlo": "July 6", "Andy Warhol": "August 6",
  "Johann Sebastian Bach": "March 31", "Antonio Vivaldi": "March 4", "Wolfgang Amadeus Mozart": "January 27",
  "Pyotr Ilyich Tchaikovsky": "May 7", "Louis Armstrong": "August 4", "Elvis Presley": "January 8", "Bob Marley": "February 6",
  "Michael Jackson": "August 29", "Jane Austen": "December 16", "Victor Hugo": "February 26", "Edgar Allan Poe": "January 19",
  "Charles Dickens": "February 7", "Leo Tolstoy": "September 9", "Mark Twain": "November 30", "Ernest Hemingway": "July 21",
  "George Orwell": "June 25", "Anne Frank": "June 12", "Babe Ruth": "February 6", "Jesse Owens": "September 12",
  "Jackie Robinson": "January 31", "Muhammad Ali": "January 17",
};
