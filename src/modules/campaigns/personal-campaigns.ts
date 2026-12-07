export interface PersonalCampaigns {
  personal(userId: string): Promise<{ id: string }>
}
