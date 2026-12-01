'use client'

import { useSubscription } from '@/providers/jkSubscriptionProvider'
import { useQuery } from 'convex/react'
import { api } from '@/convex/_generated/api'
import { useState } from 'react'
import { useAuth } from '@/providers/jkAuthProvider'
import { jobLimitFor, planLimits } from '@/convex/plans'

interface FeatureLimits {
  documentsPerMonth: number
  jobsLimit: number | null // null means unlimited
}

export function useFeatureAccess() {
  const { planId, subscription } = useSubscription()
  const { isAuthenticated } = useAuth()
  const usage = useQuery(api.usage.getUserUsage, isAuthenticated ? {} : "skip")
  const [upgradeModal, setUpgradeModal] = useState<{
    isOpen: boolean
    feature: string
    currentLimit: string
    currentPlan?: string
  }>({
    isOpen: false,
    feature: '',
    currentLimit: '',
  })

  // The plan the person is on now, and its limits from convex/plans.ts (the same table the
  // server enforces). Job limits keep the old "Pro never demotes" rule.
  const currentPlan = planId || 'free'
  const limits: FeatureLimits = {
    documentsPerMonth: planLimits(subscription).documentsPerMonth,
    jobsLimit: jobLimitFor(subscription).limit,
  }

  // Check if user can generate documents
  const canGenerateDocument = () => {
    try {
      if (!usage) return true // Allow if loading

      const used = usage.documentsGeneratedThisMonth || 0
      const limit = limits.documentsPerMonth

      if (used >= limit) {
        setUpgradeModal({
          isOpen: true,
          feature: 'AI-generated documents',
          currentLimit: `${limit} documents/month`,
          currentPlan: currentPlan,
        })
        return false
      }

      return true
    } catch (error) {
      // Silently catch errors to prevent dev console spam
      console.error('Error checking document generation limit:', error)
      return true // Allow on error to prevent blocking users
    }
  }

  // Check if user can add jobs
  const canAddJob = () => {
    try {
      if (!usage) return true // Allow if loading

      const currentJobs = usage.jobsCount || 0
      const limit = limits.jobsLimit

      if (limit !== null && currentJobs >= limit) {
        setUpgradeModal({
          isOpen: true,
          feature: 'Job tracking',
          currentLimit: `${limit} jobs`,
          currentPlan: currentPlan,
        })
        return false
      }

      return true
    } catch (error) {
      // Silently catch errors to prevent dev console spam
      console.error('Error checking job limit:', error)
      return true // Allow on error to prevent blocking users
    }
  }

  // Get current usage stats
  const getUsageStats = () => {
    try {
      if (!usage) {
        return {
          documentsUsed: 0,
          documentsLimit: limits.documentsPerMonth,
          jobsUsed: 0,
          jobsLimit: limits.jobsLimit,
        }
      }

      return {
        documentsUsed: usage.documentsGeneratedThisMonth || 0,
        documentsLimit: limits.documentsPerMonth,
        jobsUsed: usage.jobsCount || 0,
        jobsLimit: limits.jobsLimit,
      }
    } catch (error) {
      // Silently catch errors to prevent dev console spam
      console.error('Error getting usage stats:', error)
      return {
        documentsUsed: 0,
        documentsLimit: limits.documentsPerMonth,
        jobsUsed: 0,
        jobsLimit: limits.jobsLimit,
      }
    }
  }

  return {
    canGenerateDocument,
    canAddJob,
    getUsageStats,
    upgradeModal,
    setUpgradeModal,
    limits,
    usage,
  }
}

