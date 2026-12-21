export interface Place {
    id: string;
    label: string;
    /** Completes "You're ..." */
    where: string;
    idea: string;
    /** Added to the tutor's instructions so it plays the scene. Empty for free conversation. */
    prompt: string;
    image?: string;
    alt?: string;
}

const scene = (setting: string) =>
    `CHOSEN SCENE: The learner picked this setting for today's conversation: ${setting} Play the person they would meet there, open the scene as soon as they greet you, and stay in it unless they change the subject.`;

export const PLACES: Place[] = [
    {
        id: 'cafe', label: 'Café', where: 'at the café', idea: 'Order something, then stay for a chat.',
        image: '/images/scenes/cafe.webp', alt: 'Three friends talking over coffee in a sunny café',
        prompt: scene('a neighbourhood café where they are ordering a drink and something to eat.'),
    },
    {
        id: 'market', label: 'Market', where: 'at the market', idea: 'Ask what’s fresh and what it costs.',
        image: '/images/scenes/market.webp', alt: 'A shopper and a stallholder talking over crates of peppers and tomatoes',
        prompt: scene('an open-air food market where they are buying fruit and vegetables.'),
    },
    {
        id: 'city', label: 'Old town', where: 'in the old town', idea: 'You’re a little lost. Ask the way.',
        image: '/images/scenes/city.webp', alt: 'A traveller with a map asking an older couple for directions',
        prompt: scene('a street in the old town where they are asking a local for directions.'),
    },
    {
        id: 'airport', label: 'Airport', where: 'at the airport', idea: 'Find your gate and sort out your trip.',
        image: '/images/scenes/travel.webp', alt: 'Two travellers asking for help at an airport information desk',
        prompt: scene('an airport information desk where they need help with their flight and onward travel.'),
    },
    {
        id: 'pharmacy', label: 'Pharmacy', where: 'at the pharmacy', idea: 'Explain what’s wrong and what you need.',
        image: '/images/scenes/hospital.webp', alt: 'A pharmacist explaining medicine to a customer',
        prompt: scene('a pharmacy where they are describing a minor, everyday complaint. This is language practice, so do not give real medical advice.'),
    },
    { id: 'open', label: 'Just talk', where: 'free to talk', idea: 'No scene. Bring up anything you like.', prompt: '' },
];
