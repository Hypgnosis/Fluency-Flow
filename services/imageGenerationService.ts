/**
 * Scene pictures for Talk. When the tutor sets a scene ("imagine you are at the market..."), the
 * conversation shows a matching illustration from a fixed library in /public/images/scenes.
 *
 * The pictures were made with Nano Banana 3 in Google Flow and contain no writing, so they fit
 * every language. Picking one is instant and free: nothing is generated while the user talks.
 */

export type SceneId =
    | 'cafe' | 'restaurant' | 'market' | 'shop' | 'airport' | 'hotel' | 'station'
    | 'doctor' | 'pharmacy' | 'kitchen' | 'office' | 'school' | 'park' | 'beach' | 'street';

export interface Scene {
    id: SceneId;
    src: string;
    alt: string;
}

/**
 * Words that put the conversation in each place, in English and Spanish plus the main place
 * nouns in French, Portuguese, Italian and German. Matching ignores case and accents and allows
 * a plural "s"/"es", so "cafés" and "restaurantes" match too.
 */
const LIBRARY: ReadonlyArray<{ id: SceneId; alt: string; words: string[] }> = [
    {
        id: 'cafe', alt: 'A woman orders a coffee at a café counter',
        words: ['café', 'coffee', 'coffee shop', 'bakery', 'pastry', 'croissant', 'cafetería', 'panadería', 'pan dulce', 'boulangerie', 'padaria', 'panetteria', 'bäckerei', 'kaffee'],
    },
    {
        id: 'restaurant', alt: 'A waiter takes a couple’s order in a restaurant',
        words: ['restaurant', 'restaurante', 'ristorante', 'waiter', 'waitress', 'menu', 'menú', 'the bill', 'the check', 'dinner', 'mesero', 'mesera', 'camarero', 'camarera', 'la cuenta', 'cena', 'garçon', 'garcom', 'cameriere', 'kellner'],
    },
    {
        id: 'market', alt: 'A shopper picks tomatoes at an open-air market',
        words: ['market', 'supermarket', 'grocery', 'groceries', 'fruit', 'vegetable', 'mercado', 'supermercado', 'tianguis', 'fruta', 'verdura', 'marché', 'mercato', 'markt'],
    },
    {
        id: 'shop', alt: 'A shop assistant helps a customer choose a sweater',
        words: ['shop', 'shopping', 'store', 'clothes', 'clothing', 'mall', 'try on', 'fitting room', 'tienda', 'ropa', 'centro comercial', 'talla', 'probador', 'boutique', 'loja', 'negozio', 'geschäft'],
    },
    {
        id: 'airport', alt: 'A traveler checks in for a flight at the airport',
        words: ['airport', 'flight', 'plane', 'passport', 'boarding', 'luggage', 'suitcase', 'aeropuerto', 'vuelo', 'avión', 'pasaporte', 'equipaje', 'maleta', 'aéroport', 'aeroporto', 'flughafen'],
    },
    {
        id: 'hotel', alt: 'A receptionist hands a key card to a hotel guest',
        words: ['hotel', 'check in', 'checking in', 'reception', 'room key', 'reservation', 'recepción', 'habitación', 'reservación', 'hospedaje', 'hôtel', 'albergo'],
    },
    {
        id: 'station', alt: 'A station worker gives directions on a train platform',
        words: ['train station', 'the train', 'bus station', 'bus stop', 'subway', 'tren', 'estación de tren', 'estación de autobuses', 'parada de autobús', 'andén', 'gare', 'estação', 'stazione', 'bahnhof'],
    },
    {
        id: 'doctor', alt: 'A doctor listens to a patient in a clinic',
        words: ['doctor', 'hospital', 'clinic', 'nurse', 'appointment', 'médico', 'médica', 'doctora', 'clínica', 'consultorio', 'enfermera', 'enfermero', 'me duele', 'dolor de', 'médecin', 'medico', 'arzt', 'krankenhaus'],
    },
    {
        id: 'pharmacy', alt: 'A pharmacist explains a medicine to a customer',
        words: ['pharmacy', 'drugstore', 'medicine', 'pill', 'farmacia', 'medicina', 'medicamento', 'pastilla', 'pharmacie', 'farmácia', 'apotheke'],
    },
    {
        id: 'kitchen', alt: 'Two friends cook dinner together in a home kitchen',
        words: ['kitchen', 'cook', 'cooking', 'recipe', 'cocina', 'cocinar', 'cocinando', 'receta', 'cuisine', 'cozinha', 'cucina', 'küche'],
    },
    {
        id: 'office', alt: 'A new employee meets a colleague at the office',
        words: ['office', 'coworker', 'colleague', 'boss', 'job interview', 'oficina', 'compañero de trabajo', 'jefe', 'jefa', 'entrevista de trabajo', 'reunión', 'escritório', 'ufficio', 'büro'],
    },
    {
        id: 'school', alt: 'Adult students in a bright classroom',
        words: ['school', 'classroom', 'university', 'library', 'escuela', 'colegio', 'salón de clases', 'universidad', 'biblioteca', 'école', 'escola', 'scuola', 'schule'],
    },
    {
        id: 'park', alt: 'Friends walking a dog greet a neighbor in the park',
        words: ['park', 'picnic', 'garden', 'parque', 'jardín', 'parc', 'parco', 'garten'],
    },
    {
        id: 'beach', alt: 'A couple sets up an umbrella on a sunny beach',
        words: ['beach', 'ocean', 'swim', 'swimming', 'playa', 'nadar', 'plage', 'praia', 'spiaggia', 'strand'],
    },
    {
        id: 'street', alt: 'A local gives a tourist directions on a city street',
        words: ['street', 'downtown', 'directions', 'neighborhood', 'turn left', 'turn right', 'calle', 'centro', 'cuadra', 'cómo llego', 'a la derecha', 'a la izquierda', 'rue', 'rua', 'strasse'],
    },
];

/** Lowercase without accents, so "Café" and "cafe" are the same word. */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const MATCHERS = LIBRARY.map(scene => ({
    ...scene,
    re: new RegExp(`\\b(?:${scene.words.map(w => escapeRe(fold(w)).replace(/ /g, '\\s+')).join('|')})(?:s|es)?\\b`, 'g'),
}));

export const sceneSrc = (id: SceneId) => `/images/scenes/${id}.webp`;

/**
 * The picture for what the tutor just said, or null when it names no place we have a picture
 * for, or names the same place as the picture already shown (the conversation is still there).
 */
export function pickScene(tutorText: string, previous?: SceneId | null): Scene | null {
    const text = fold(tutorText);
    let best: (typeof MATCHERS)[number] | null = null;
    let bestCount = 0;
    for (const m of MATCHERS) {
        const count = text.match(m.re)?.length ?? 0;
        if (count > bestCount) {
            best = m;
            bestCount = count;
        }
    }
    if (!best || best.id === previous) return null;
    return { id: best.id, src: sceneSrc(best.id), alt: best.alt };
}

/** A scene by id (for the dev preview of the Talk screen). */
export function sceneById(id: SceneId): Scene {
    const scene = LIBRARY.find(s => s.id === id) ?? LIBRARY[0];
    return { id: scene.id, src: sceneSrc(scene.id), alt: scene.alt };
}

/** Every scene in the library (for tests and preloading). */
export const ALL_SCENES: readonly SceneId[] = LIBRARY.map(s => s.id);
