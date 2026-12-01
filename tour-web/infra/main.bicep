// tour-web in an organization's own Azure subscription (ADR 0034): a Flex Consumption function app whose managed
// identity alone reaches a private storage account that takes no shared keys, with Application Insights for its logs.
// Deploy it into a resource group of its own:
//   az deployment group create -g <group> -f main.bicep -p githubClientId=... githubClientSecret=... githubWebhookSecret=... sessionKey=... toursKey=...

@description('A short name for the instance, used in its resources\' names.')
@minLength(3)
@maxLength(16)
param name string = 'tours'

param location string = resourceGroup().location

@description('The address readers use, such as https://tours.example.com; the app\'s own address if empty.')
param publicUrl string = ''

@description('The GitHub App\'s client ID, from its settings page.')
param githubClientId string

@secure()
@description('One of the GitHub App\'s client secrets.')
param githubClientSecret string

@secure()
@description('The secret the GitHub App signs its webhook deliveries with.')
param githubWebhookSecret string

@secure()
@description('32 random bytes as base64, such as from `openssl rand -base64 32`, which seal readers\' sessions.')
param sessionKey string

@secure()
@description('32 random bytes as base64, which every tour\'s key is sealed with besides its commits. Pass the same one every time: tours sealed with another can\'t be opened.')
param toursKey string

@description('The GitHub user IDs, comma-separated, of the administrators who can delete any tour they can read.')
param administratorIds string = ''

@description('The GitHub App\'s public page, such as https://github.com/apps/laneway-tours, which the instance\'s front page links to for installing it.')
param githubAppUrl string = ''

param githubUrl string = 'https://github.com'
param githubApiUrl string = 'https://api.github.com'

@description('The most instances the app scales out to, which caps what a flood of requests can cost.')
@minValue(1)
@maxValue(1000)
param maximumInstanceCount int = 10

var suffix = uniqueString(resourceGroup().id, name)
var appName = '${name}-${suffix}'
var storageName = take('st${toLower(replace(name, '-', ''))}${suffix}', 24)
// Storage Blob Data Owner: the host's timer locks, the deployment package, and the tours. Storage Table Data
// Contributor: the host's diagnostic events.
var blobDataOwner = 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b'
var tableDataContributor = '0a9a7e1f-b9d0-4cc4-a60d-0319b160aaa3'

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName
  location: location
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    defaultToOAuthAuthentication: true
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

// No soft delete: a tour its publisher or an administrator deletes is gone at once.
resource blobs 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    deleteRetentionPolicy: { enabled: false }
  }
}

resource deployments 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobs
  name: 'deployments'
  properties: { publicAccess: 'None' }
}

resource tours 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobs
  name: 'tours'
  properties: { publicAccess: 'None' }
}

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${appName}-logs'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${appName}-insights'
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logs.id
  }
}

resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: '${appName}-plan'
  location: location
  kind: 'functionapp'
  sku: { tier: 'FlexConsumption', name: 'FC1' }
  properties: { reserved: true }
}

resource app 'Microsoft.Web/sites@2024-04-01' = {
  name: appName
  location: location
  kind: 'functionapp,linux'
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
    }
    functionAppConfig: {
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${storage.properties.primaryEndpoints.blob}${deployments.name}'
          authentication: { type: 'SystemAssignedIdentity' }
        }
      }
      scaleAndConcurrency: {
        maximumInstanceCount: maximumInstanceCount
        instanceMemoryMB: 2048
      }
      runtime: { name: 'node', version: '24' }
    }
  }
}

resource settings 'Microsoft.Web/sites/config@2024-04-01' = {
  parent: app
  name: 'appsettings'
  properties: {
    AzureWebJobsStorage__accountName: storage.name
    APPLICATIONINSIGHTS_CONNECTION_STRING: insights.properties.ConnectionString
    TOUR_WEB_PUBLIC_URL: empty(publicUrl) ? 'https://${app.properties.defaultHostName}' : publicUrl
    GITHUB_URL: githubUrl
    GITHUB_API_URL: githubApiUrl
    GITHUB_CLIENT_ID: githubClientId
    GITHUB_CLIENT_SECRET: githubClientSecret
    GITHUB_WEBHOOK_SECRET: githubWebhookSecret
    TOUR_WEB_SESSION_KEY: sessionKey
    TOUR_WEB_TOURS_KEY: toursKey
    TOURS_STORAGE_URL: storage.properties.primaryEndpoints.blob
    TOURS_CONTAINER: tours.name
    TOUR_WEB_ADMIN_IDS: administratorIds
    GITHUB_APP_URL: githubAppUrl
  }
}

resource blobRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storage.id, app.id, blobDataOwner)
  scope: storage
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', blobDataOwner)
    principalId: app.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

resource tableRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storage.id, app.id, tableDataContributor)
  scope: storage
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', tableDataContributor)
    principalId: app.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

output appName string = app.name
output url string = empty(publicUrl) ? 'https://${app.properties.defaultHostName}' : publicUrl
output callbackUrl string = '${empty(publicUrl) ? 'https://${app.properties.defaultHostName}' : publicUrl}/auth/callback'
output webhookUrl string = '${empty(publicUrl) ? 'https://${app.properties.defaultHostName}' : publicUrl}/github/notices'
