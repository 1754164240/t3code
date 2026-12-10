/**
 * Generates isolated per-user Kubernetes resources (PVC, Deployment, Service)
 * so every user has an independent filesystem, workspace repos, network namespace,
 * and CPU/memory quota when running unit tests or AI tasks.
 */

export function userResourceNames(userId) {
  return {
    pvcName: `whitefield-data-${userId}`,
    deploymentName: `whitefield-user-${userId}`,
    serviceName: `whitefield-user-${userId}`,
    userEnvSecretName: `whitefield-user-${userId}-env`,
  };
}

export function buildUserServiceHost(userId, namespace) {
  const { serviceName } = userResourceNames(userId);
  return `${serviceName}.${namespace}.svc.cluster.local`;
}

function buildRepoInitContainer(config) {
  const repos = (config.initRepos ?? [])
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (repos.length === 0) return null;

  // Each entry may be a git URL or "dirName=gitUrl". Clones only when directory does not yet exist.
  const scriptLines = ["set -eu", "mkdir -p /workspace", "cd /workspace"];

  for (const entry of repos) {
    const eqIndex = entry.indexOf("=");
    const hasCustomDir = eqIndex > 0 && !entry.slice(0, eqIndex).includes("://");
    const url = hasCustomDir ? entry.slice(eqIndex + 1).trim() : entry;
    const rawName = hasCustomDir
      ? entry.slice(0, eqIndex).trim()
      : url
          .replace(/\/+$/u, "")
          .split("/")
          .pop()
          ?.replace(/\.git$/u, "") || "repo";
    const safeDir = rawName.replace(/[^a-zA-Z0-9._-]/gu, "-");
    const safeUrl = url.replace(/'/gu, "'\\''");
    scriptLines.push(
      `if [ ! -d '${safeDir}/.git' ]; then echo "Cloning ${safeDir}..."; git clone '${safeUrl}' '${safeDir}' || echo "WARN: clone ${safeDir} failed"; fi`,
    );
  }

  return {
    name: "workspace-repo-init",
    image: config.userImage,
    imagePullPolicy: config.imagePullPolicy,
    command: ["/bin/sh", "-c", scriptLines.join("\n")],
    envFrom: [
      { secretRef: { name: config.sharedGatewaySecretName } },
      ...(config.gitCredentialsSecretName
        ? [{ secretRef: { name: config.gitCredentialsSecretName, optional: true } }]
        : []),
    ],
    volumeMounts: [
      {
        name: "data",
        mountPath: "/workspace",
        subPath: "workspace",
      },
    ],
    resources: {
      requests: { cpu: "100m", memory: "256Mi" },
      limits: { cpu: "1", memory: "1Gi" },
    },
  };
}

export function buildUserPvcManifest(user, config) {
  const { pvcName } = userResourceNames(user.userId);
  return {
    apiVersion: "v1",
    kind: "PersistentVolumeClaim",
    metadata: {
      name: pvcName,
      namespace: config.namespace,
      labels: {
        app: "whitefield-user",
        "whitefield.io/managed-by": "whitefield-hub",
        "whitefield.io/user": user.userId,
      },
    },
    spec: {
      accessModes: ["ReadWriteOnce"],
      ...(config.storageClassName ? { storageClassName: config.storageClassName } : {}),
      resources: {
        requests: {
          storage: config.storageSize,
        },
      },
    },
  };
}

export function buildUserDeploymentManifest(user, config) {
  const { pvcName, deploymentName, userEnvSecretName } = userResourceNames(user.userId);
  const initContainer = buildRepoInitContainer(config);

  const env = [
    { name: "WF_AUTH_TRUST_SSO_HEADER", value: "true" },
    { name: "WF_USER_ID", value: user.userId },
    { name: "WF_USER_EMAIL", value: user.email },
  ];

  if (config.proxySecretK8sName) {
    env.push({
      name: "WF_AUTH_PROXY_SECRET",
      valueFrom: {
        secretKeyRef: {
          name: config.proxySecretK8sName,
          key: config.proxySecretK8sKey,
        },
      },
    });
  } else if (config.proxySecret) {
    env.push({
      name: "WF_AUTH_PROXY_SECRET",
      value: config.proxySecret,
    });
  }

  return {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: deploymentName,
      namespace: config.namespace,
      labels: {
        app: "whitefield-user",
        "whitefield.io/managed-by": "whitefield-hub",
        "whitefield.io/user": user.userId,
      },
      annotations: {
        "whitefield.io/username": user.username,
        "whitefield.io/email": user.email,
      },
    },
    spec: {
      replicas: 1,
      strategy: { type: "Recreate" },
      selector: {
        matchLabels: {
          app: "whitefield-user",
          "whitefield.io/user": user.userId,
        },
      },
      template: {
        metadata: {
          labels: {
            app: "whitefield-user",
            "whitefield.io/managed-by": "whitefield-hub",
            "whitefield.io/user": user.userId,
          },
        },
        spec: {
          automountServiceAccountToken: false,
          securityContext: {
            runAsNonRoot: true,
            runAsUser: 10001,
            runAsGroup: 10001,
            fsGroup: 10001,
          },
          ...(initContainer ? { initContainers: [initContainer] } : {}),
          containers: [
            {
              name: "whitefield",
              image: config.userImage,
              imagePullPolicy: config.imagePullPolicy,
              env,
              ports: [{ containerPort: 3773, name: "http" }],
              envFrom: [
                { secretRef: { name: config.sharedGatewaySecretName } },
                { secretRef: { name: userEnvSecretName, optional: true } },
              ],
              readinessProbe: {
                httpGet: { path: "/api/whitefield/auth/config", port: "http" },
                initialDelaySeconds: 3,
                periodSeconds: 3,
                timeoutSeconds: 3,
                failureThreshold: 20,
              },
              livenessProbe: {
                httpGet: { path: "/api/whitefield/auth/config", port: "http" },
                initialDelaySeconds: 15,
                periodSeconds: 15,
                timeoutSeconds: 3,
                failureThreshold: 5,
              },
              volumeMounts: [
                { name: "data", mountPath: "/data/whitefield", subPath: "state" },
                { name: "data", mountPath: "/workspace", subPath: "workspace" },
                {
                  name: "policy",
                  mountPath: "/etc/t3code/policy.json",
                  subPath: "policy.json",
                  readOnly: true,
                },
              ],
              resources: {
                requests: {
                  cpu: config.userCpuRequest,
                  memory: config.userMemoryRequest,
                },
                limits: {
                  cpu: config.userCpuLimit,
                  memory: config.userMemoryLimit,
                },
              },
            },
          ],
          volumes: [
            { name: "data", persistentVolumeClaim: { claimName: pvcName } },
            {
              name: "policy",
              configMap: { name: config.policyConfigMapName, defaultMode: 0o444 },
            },
          ],
        },
      },
    },
  };
}

export function buildUserServiceManifest(user, config) {
  const { serviceName } = userResourceNames(user.userId);
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: {
      name: serviceName,
      namespace: config.namespace,
      labels: {
        app: "whitefield-user",
        "whitefield.io/managed-by": "whitefield-hub",
        "whitefield.io/user": user.userId,
      },
    },
    spec: {
      type: "ClusterIP",
      selector: {
        app: "whitefield-user",
        "whitefield.io/user": user.userId,
      },
      ports: [
        {
          name: "http",
          port: 3773,
          targetPort: "http",
        },
      ],
    },
  };
}
