export interface MapDimensions {
  widthFeet: number
  heightFeet: number
}

export const defaultMapScale = 5 / 64

export function boardDimensions({ widthFeet, heightFeet }: MapDimensions, feetPerPixel: number) {
  return { width: widthFeet / feetPerPixel, height: heightFeet / feetPerPixel }
}
