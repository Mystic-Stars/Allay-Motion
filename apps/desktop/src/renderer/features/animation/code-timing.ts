/** 停手这么久、文本又解析得过，就生效 */
export const APPLY_MS = 80;
/** 写到一半解析不过的，多等一会儿才交出去报错 */
export const INVALID_MS = 400;
/** 两次生效隔得比这短，算同一段输入，只占一步撤销 */
export const MERGE_MS = 1000;
