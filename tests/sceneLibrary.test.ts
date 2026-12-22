import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_SCENES, pickScene, sceneSrc } from '../services/imageGenerationService';

describe('scene library', () => {
    it('picks the place the tutor names, in English and Spanish', () => {
        expect(pickScene('Imagine you are at a restaurant and the waiter asks what you want.')?.id).toBe('restaurant');
        expect(pickScene('Imagina que estás en el aeropuerto con tu pasaporte en la mano.')?.id).toBe('airport');
        expect(pickScene('Vamos a la farmacia a comprar medicina.')?.id).toBe('pharmacy');
        expect(pickScene("Let's practice: you are at the train station.")?.id).toBe('station');
    });

    it('ignores accents, case and plurals', () => {
        expect(pickScene('VAMOS A LA CAFETERIA')?.id).toBe('cafe');
        expect(pickScene('Hay muchos restaurantes en esta calle, ¿cuál prefieres para cenar?')?.id).toBe('restaurant');
        expect(pickScene('We could visit two markets today.')?.id).toBe('market');
    });

    it('shows nothing when no place is named', () => {
        expect(pickScene('Great job! For example, you can just say hello.')).toBeNull();
        expect(pickScene('Nice meeting you! What city are you from?')).toBeNull();
        expect(pickScene('I train every morning before work.')).toBeNull();
    });

    it('does not match a place inside another word', () => {
        expect(pickScene('Is there parking nearby?')).toBeNull();
        expect(pickScene('Na segunda-feira eu trabalho.')).toBeNull();
    });

    it('does not repeat the picture already shown', () => {
        const first = pickScene('Welcome to the hotel! Here is your room key.');
        expect(first?.id).toBe('hotel');
        expect(pickScene('Your hotel room is on the third floor.', first!.id)).toBeNull();
        expect(pickScene('Now you go to the beach.', first!.id)?.id).toBe('beach');
    });

    it('prefers the place mentioned most', () => {
        expect(pickScene('At the airport, before your flight, you buy a coffee.')?.id).toBe('airport');
    });

    it('has a picture file for every scene', () => {
        for (const id of ALL_SCENES) {
            expect(existsSync(resolve(__dirname, '../public', sceneSrc(id).slice(1))), id).toBe(true);
        }
    });
});
