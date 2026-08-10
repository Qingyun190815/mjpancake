declare module "@kobalab/majiang-core" {
  export interface MajiangShoupai {
    clone(): MajiangShoupai;
  }

  export interface HuleParam {
    rule: Record<string, unknown>;
    zhuangfeng: number;
    menfeng: number;
    hupai: {
      lizhi: number;
      yifa: boolean;
      qianggang: boolean;
      lingshang: boolean;
      haidi: number;
      tianhu: number;
    };
    baopai: string[];
    fubaopai: string[] | null;
    jicun: { changbang: number; lizhibang: number };
  }

  export interface HuleResult {
    hupai?: Array<{ name: string; fanshu: number | string }>;
    fu?: number;
    fanshu?: number;
    damanguan?: number;
    defen: number;
    fenpei?: number[];
  }

  const Majiang: {
    rule(overrides?: Record<string, unknown>): Record<string, unknown>;
    Shoupai: { fromString(value: string): MajiangShoupai };
    Util: {
      hule(shoupai: MajiangShoupai, rongpai: string | null, param: HuleParam): HuleResult | undefined;
      hule_param(param?: Record<string, unknown>): HuleParam;
    };
  };
  export default Majiang;
}
