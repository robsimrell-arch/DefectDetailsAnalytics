import socket
import ssl
import time

################################################################################
class PfsClient:
	port = 50000
	response = ''
	requestType = None
	
	
	def __init__(self, host, database=None, workCenter=None, timeout=60):
		self.host = host
		self.database = database
		self.workCenter = workCenter
		self.timeout = timeout
	
	#-----------------------------------------------------------------------------
	def pfs_login(self, requestData):
		self.requestType = 'PfsVerifyUserInput'
		self.send_request(requestData)
		return True
	
	#-----------------------------------------------------------------------------
	def pfs_query(self, requestData):
		self.requestType = 'PfsQuery'
		self.send_request(requestData)
		return True
	
	#-----------------------------------------------------------------------------
	def pfs_send_results(self, requestData):
		self.requestType = 'PfsSendResults'
		self.send_request(requestData)
		return True
		
	#-----------------------------------------------------------------------------
	def send_request(self, requestData):
		try:
			self.requestData = requestData.copy()
			if self.database is not None:
				self.requestData['DATABASE'] = self.database
			
			if self.workCenter is not None:
				self.requestData['WORK_CENTER'] = self.workCenter
			
			if self.requestType is not None:
				self.requestData['REQUEST_TYPE'] = self.requestType
			else:
				self.requestType = self.requestData['REQUEST_TYPE']
				
			# build the request message from the requestData dictionary
			self.request = ''
			for key, value in self.requestData.items():
				self.request += key + '=' + value + '\r\n'
			self.request += '\r\n'
			
			self._socket_io()
			
			if self.response != 'OK':
				if self.response.find('Error:') != -1:
					raise PfsErrorException(self.response)
				if self.response.find('Failure:') != -1:
					raise PfsFailureException(self.response)
				if self.response.find('Warning:') != -1:
					raise PfsWarningException(self.response)
				if self.response == '':
					raise PfsErrorException('TestLink Error: No response returned from server')
				raise PfsErrorException('TestLink Error: Unexpeced response returned from server\n' + self.response)
		finally:
			self.requestType = None
			
		return True
		
	#-----------------------------------------------------------------------------
	def _socket_io(self):
		pfsSocket = None
		pfsSocketFile = None
		communicationAttempts = 0
		communicationSuccefull = False
		while not communicationSuccefull:
			communicationAttempts +=1
			try:
				connectionAttempts = 0
				connectionSuccessfull = False
				while not connectionSuccessfull:
					connectionAttempts += 1
					if pfsSocket is not None:
						pfsSocket.close()
						pfsSocket = None
					try:
						# create the socket and connect to the server
						sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
						# Wrap socket with TSL 1.2
						pfsSocket = ssl.wrap_socket(sock, ssl_version=ssl.PROTOCOL_TLSv1_2)
						pfsSocket.connect((self.host, self.port))
						pfsSocket.settimeout(self.timeout)
						connectionSuccessfull = True
					except socket.timeout as e: 
						if pfsSocket:
							pfsSocket.close
							pfsSocket = None
						if connectionAttempts > 2:
							raise PfsErrorException("TestLink Error: Connection to the server failed.\n" + str(e))
						time.sleep(2)
					except socket.error as message: 
						if pfsSocket:
							pfsSocket.close
							pfsSocket = None
						if connectionAttempts > 2:
							raise PfsErrorException("TestLink Error: Connection to the server failed.\n" + message)
						time.sleep(2)
					
				try:
					# create a file object out of the socket so we can use the 'write' (w) and 
					# 'readline' (r) methods that file objects have
					pfsSocketFile = pfsSocket.makefile('rwb', 0)
					
					# write the request to the socket
					pfsSocketFile.write(str.encode(self.request))
					pfsSocketFile.flush()
					
					# read the response from the socket
					self.response = ''
					line = 'anything but a null string'
					while line != '':
						line = pfsSocketFile.readline().decode("utf-8").rstrip('\r\n')
						if line != '':
							self.response += line + '\n'
					
					self.response = self.response.rstrip('\r\n')
					
					# It is reasonably safe to ignore a failed PfsSendResults if the 
					# failure occures on a re-try provided that the board passed the query 
					# before the test was run.  If the client is not running the query 
					# before the boards are tested, this if statement should be removed. 
					if self.requestType == 'PfsSendResults' and communicationAttempts > 1 and self.response.find('Failure:') != -1:
						self.response = 'OK'
						
					communicationSuccefull = True
				
				except socket.timeout as e: 
					if communicationAttempts > 2:
						raise PfsErrorException("TestLink Error: Communication with server failed.\n" + str(e))
				except socket.error as message: 
					if communicationAttempts > 2:
						raise PfsErrorException("TestLink Error: Communication with server failed.\n" + message)
					time.sleep(2)
				
			finally:
				if pfsSocketFile is not None:
					pfsSocketFile.close()
					pfsSocketFile = None
				if pfsSocket is not None:
					pfsSocket.close()
					pfsSocket = None
					
################################################################################
class PfsErrorException(Exception):
	def __init__(self, value):
		self.parameter = value
	
	def __str__(self):
		return repr(self.parameter)

################################################################################
class PfsFailureException(Exception):
	def __init__(self, value):
		self.parameter = value
	
	def __str__(self):
		return repr(self.parameter)

################################################################################
class PfsWarningException(Exception):
	def __init__(self, value):
		self.parameter = value
	
	def __str__(self):
		return repr(self.parameter)


