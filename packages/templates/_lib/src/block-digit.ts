// 签条和燕尾旗使用同一套粗笔画数字。坐标原点在单字中心，字面宽 70、高 106。
export const BLOCK_DIGIT = `
  bool digit(vec2 q, float n) {
    if (abs(q.y) > 53.0 || abs(q.x) > 35.0) return false;
    if (n == 1.0) return q.x > 2.0 || (q.x > -17.0 && q.y > 18.0 && q.y < 43.0);
    float y = q.y;
    bool right = q.x > 4.0;
    bool left = q.x < -4.0;
    if (abs(y) < 4.0 && abs(q.x) > 26.0 && n != 0.0) return false;
    if (y > 29.0 && n != 4.0) return true;
    if (y < -29.0 && n != 4.0 && n != 7.0) return true;
    if (abs(y) <= 11.0 && n != 0.0 && n != 7.0) return true;
    if (y > 0.0) return (right && n != 5.0 && n != 6.0) || (left && n != 2.0 && n != 3.0 && n != 7.0);
    return (left && (n == 0.0 || n == 2.0 || n == 6.0 || n == 8.0)) || (right && n != 2.0);
  }
`;
