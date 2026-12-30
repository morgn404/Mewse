FROM eclipse-temurin:21-jre
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/lavalink
COPY Lavalink.jar application.yml start.sh ./
COPY plugins ./plugins
RUN chown -R 10001:10001 /opt/lavalink
USER 10001:10001
EXPOSE 4141
CMD ["bash", "start.sh"]
