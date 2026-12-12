// Malformed id URL segments every id-taking route must reject (test fixture)
export const INVALID_ID_PARAMS = [
  "",
  "0",
  "007",
  "1.5",
  "-1",
  "+7",
  "0x10",
  "1e3",
  " 7",
  "2147483648",
];
