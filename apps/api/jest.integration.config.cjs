module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'test',
  testRegex: '.*\\.integration\\.spec\\.ts$',
  transform: { '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  moduleNameMapper: { '^@revendo/contracts$': '<rootDir>/../../../packages/contracts/src/index.ts' },
  testEnvironment: 'node',
  testTimeout: 30000,
};
