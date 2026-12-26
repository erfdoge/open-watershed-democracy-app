import c from 'country-to-currency';
export const getCurrency = () => ({ ...(c.default || c) });
