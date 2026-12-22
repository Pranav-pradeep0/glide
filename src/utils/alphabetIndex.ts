/** The A–Z strip's letter for a string: its first letter without accents, or '#'. */
export function indexLetter(text: string): string {
    const first = text.trim().normalize('NFD').charAt(0).toUpperCase();
    return first >= 'A' && first <= 'Z' ? first : '#';
}
