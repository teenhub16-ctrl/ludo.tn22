// اختيار صيغة الجملة حسب جنس صاحبها: 'f' أنثى، وغير ذلك (ذكر أو غير معروف) صيغة المذكر
export function gw(gender: string | undefined, male: string, female: string): string {
  return gender === 'f' ? female : male;
}
