export const appName = '基于小语言模型的无人系统仿真平台';
export const localFile = (path: string) => `${import.meta.env.BASE_URL}${path}`;
export const asset = (path: string) => localFile(`assets/${path}`);
