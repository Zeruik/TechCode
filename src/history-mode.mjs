export const historyOnly=argv=>argv.includes('--offline-history')
export function launchDesktop(argv,normal,review){
  return historyOnly(argv)?review():normal()
}
