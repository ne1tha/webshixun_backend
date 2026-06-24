export type AppRuntime = {
  appName: string;
  environment: 'development' | 'test' | 'production';
};

export const defaultRuntime: AppRuntime = {
  appName: 'edu-platform',
  environment: 'development'
};
