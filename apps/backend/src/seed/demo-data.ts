import { SeededRandom } from './random.js';

/** Another number would give other demo data, next to what is already in somebody's database. */
const SEED = 12;

/** Public on purpose, which is why the seed runs only against a local database. */
export const DEMO_PASSWORD = 'loopsnap-demo';

const POSTS_PER_USER = 5;
const HOUR = 60;
const DAY = 24 * HOUR;

const PEOPLE = [
  { name: 'Maya Chen', bio: 'Collecting sunsets, one bay at a time.' },
  { name: 'Leo Novak', bio: 'Mountains first, coffee second.' },
  { name: 'Priya Patel', bio: 'Architect. I look up a lot.' },
  { name: 'Sam Okafor', bio: 'Weekend hiker with a weekday job.' },
  { name: 'Elena Rossi', bio: 'Film cameras and long walks.' },
  { name: 'Jonas Berg', bio: 'Cold water, warm sweaters.' },
  { name: 'Aiko Tanaka', bio: 'Night owl. City lights.' },
  { name: 'Omar Haddad', bio: 'Sand in every lens.' },
  { name: 'Nina Kowalska', bio: 'Forests, mushrooms, fog.' },
  { name: 'Tiago Silva', bio: null },
] as const;

/** Ten captions for each kind of picture; together one for every post. */
const CAPTIONS = {
  sea: [
    'The sea was completely still this morning.',
    'Last swim of the year. Probably.',
    'Salt on everything, no regrets.',
    'We had the whole bay to ourselves.',
    'Waited an hour for this light.',
    'Low tide, high spirits.',
    'The ferry was late, the view was not.',
    'Postcard weather.',
    'Listening to the waves instead of my phone.',
    'Blue on blue on blue.',
  ],
  mountains: [
    'Five hours up, ten minutes of view, worth it.',
    'First snow on the ridge.',
    'The map said "easy". The map lied.',
    'Breakfast above the clouds.',
    'Every turn looked like this.',
    'My knees disagree, but what a day.',
    'Thin air, thick socks.',
    'The summit was closed, so we stayed here.',
    'Golden hour on the north face.',
    'Somewhere up there is our tent.',
  ],
  desert: [
    'So quiet that you can hear the sand.',
    'Sunrise after a very cold night.',
    'Dunes move. Slowly, but they do.',
    'Two litres of water were not enough.',
    'Footprints gone by lunch.',
    'Nothing for miles, in the best way.',
    'The sky does all the work here.',
    'Heat haze or art? You decide.',
    'We followed the ridge until the sun was gone.',
    'Shoes: full. Heart: also full.',
  ],
  forest: [
    'Fog days are the best days.',
    'It smells like rain and pine.',
    'Got lost. Recommend it.',
    'The old path behind the village.',
    'Mushroom season is open.',
    'Green in at least forty shades.',
    'No signal, no problem.',
    'Heard an owl, saw a squirrel.',
    'Same tree, fourth autumn in a row.',
    'Walking slowly on purpose.',
  ],
  city: [
    'Missed the last train, got this instead.',
    'Everyone in those windows has a story.',
    'The city after the rain.',
    'Rooftop number seven this month.',
    'It never gets dark here, only blue.',
    'One light for every late email.',
    'Our street from the other side.',
    'Night shift views.',
    'Quiet, for a city of three million.',
    'Found the best corner table in town.',
  ],
} as const;

export type Scene = keyof typeof CAPTIONS;
const SCENES = Object.keys(CAPTIONS) as [Scene, ...Scene[]];

const COMMENTS = [
  'This is beautiful!',
  'Where is this?',
  'I need to go there.',
  'The colours!',
  'Adding this to my list.',
  'Was it cold?',
  'You always find the best places.',
  'Wow.',
  'Take me with you next time.',
  'I was there last year, it rained the whole week.',
  'This made my morning.',
  'Print it and hang it up.',
] as const;

/** What a picture shows. `seed` makes two pictures of one kind different. */
export type Picture = { key: string; seed: number } & (
  { kind: 'portrait' } | { kind: 'photo' | 'story'; scene: Scene }
);

interface Owned {
  userId: string;
  /** Age in minutes at the moment the seed runs. */
  minutesAgo: number;
}

export interface DemoData {
  users: { id: string; name: string; email: string; bio: string | null; picture: Picture }[];
  follows: { followerId: string; followingId: string; minutesAgo: number }[];
  posts: (Owned & { id: string; caption: string; picture: Picture })[];
  likes: (Owned & { id: string; postId: string })[];
  comments: (Owned & { id: string; postId: string; text: string })[];
  stories: (Owned & { id: string; picture: Picture })[];
}

/**
 * The demo users and everything they did, the same at every call. Ages instead of dates, so the
 * data looks recent whenever it is written.
 */
export function createDemoData(): DemoData {
  const random = new SeededRandom(SEED);
  const pictureBase = () => ({ key: `${random.uuid()}.webp`, seed: random.int(1, 1_000_000) });

  const users = PEOPLE.map(({ name, bio }) => {
    const [first] = name.toLowerCase().split(' ') as [string];
    return {
      // Readable, and easy to delete: every row of the demo goes with its user.
      id: `demo-${first}`,
      name,
      email: `${first}@demo.example.com`,
      bio,
      picture: { ...pictureBase(), kind: 'portrait' as const },
    };
  });

  // Four to six of the nine others: the feed is full, and there is still somebody to suggest.
  const follows = users.flatMap(({ id }) =>
    random
      .shuffle(users.filter((other) => other.id !== id))
      .slice(0, random.int(4, 6))
      .map((other) => ({
        followerId: id,
        followingId: other.id,
        minutesAgo: random.int(15 * DAY, 28 * DAY),
      })),
  );

  const captions = random.shuffle(
    SCENES.flatMap((scene) => CAPTIONS[scene].map((caption) => ({ scene, caption }))),
  );
  const posts = captions
    .slice(0, users.length * POSTS_PER_USER)
    .map(({ scene, caption }, index) => ({
      id: random.uuid(),
      userId: users[index % users.length]?.id ?? '',
      caption,
      minutesAgo: random.int(HOUR, 14 * DAY),
      picture: { ...pictureBase(), kind: 'photo' as const, scene },
    }));

  const likes = posts.flatMap((post) =>
    users
      .filter(() => random.next() < 0.45)
      .map(({ id }) => ({
        id: random.uuid(),
        userId: id,
        postId: post.id,
        minutesAgo: random.int(0, post.minutesAgo),
      })),
  );

  const comments = posts.flatMap((post) =>
    random
      .shuffle(users.filter(({ id }) => id !== post.userId))
      .slice(0, random.int(0, 4))
      .map(({ id }) => ({
        id: random.uuid(),
        userId: id,
        postId: post.id,
        text: random.pick(COMMENTS),
        minutesAgo: random.int(0, post.minutesAgo),
      })),
  );

  // A story lives for a day; these have some hours left.
  const stories = users.flatMap(({ id }) =>
    Array.from({ length: random.int(1, 3) }, () => ({
      id: random.uuid(),
      userId: id,
      minutesAgo: random.int(5, 16 * HOUR),
      picture: { ...pictureBase(), kind: 'story' as const, scene: random.pick(SCENES) },
    })),
  );

  return { users, follows, posts, likes, comments, stories };
}
