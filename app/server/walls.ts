// Your own walls for emails. This copy is open and lets everybody in, so choose yours before strangers can join.
// throwaway: say true for an address that you don't want. house: the company behind the @, when only a few people a day may come from it.
export const throwaway = (_email: string) => false;
export const house = (_email: string): string | null => null;
