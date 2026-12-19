/** Quality from the picture's size; wide films are short, so the width decides too (1920×800 is 1080p). */
export const qualityOfSize = (w: number, h: number) =>
    w >= 3200 || h >= 1800 ? '4K' : w >= 2200 || h >= 1300 ? '1440p' : w >= 1800 || h >= 1000 ? '1080p' : w >= 1100 || h >= 650 ? '720p' : 'SD';
